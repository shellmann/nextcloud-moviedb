#!/usr/bin/env bash
# Throwaway Nextcloud instances for the Playwright tests (tests/e2e/), one per
# supported Nextcloud version, each on another database (see instances.json).
#
#   tests/e2e/stack.sh up    [nc33|nc34|nc35|all]   start, install, create users
#   tests/e2e/stack.sh reset [nc33|nc34|nc35|all]   delete all MovieDB data, keep users and settings
#   tests/e2e/stack.sh down  [nc33|nc34|nc35|all]   remove containers, volumes and network
#
# Needs Docker (Colima: 4 CPU / 8 GB for all three) and jq. The repository is
# mounted read-only, so run `npm run build` first; code changes show up without
# a restart. The TMDB key is read from TMDB_API_KEY in .env.local (optional:
# without it the TMDB tests are skipped). Independent of the dev stack.
set -euo pipefail

cd "$(dirname "$0")/../.."
REPO=$(pwd)
INSTANCES=tests/e2e/instances.json
NET=mdb-e2e
ADMIN_PASSWORD=admin_test_pw
DB_PASSWORD=e2e_db_pw
USERS=(alice bob carol)
MARIADB_IMAGE=mariadb:11
POSTGRES_IMAGE=postgres:16

fail() { echo "error: $*" >&2; exit 1; }
command -v jq >/dev/null || fail "jq is required"
command -v docker >/dev/null || fail "docker is required"

ACTION=${1:-}
TARGET=${2:-all}
case "$ACTION" in up|down|reset) ;; *) fail "usage: $0 up|down|reset [nc33|nc34|nc35|all]" ;; esac
if [ "$TARGET" = all ]; then
	PROJECTS=()
	while IFS= read -r p; do PROJECTS+=("$p"); done < <(jq -r 'keys[]' "$INSTANCES")
else
	jq -e --arg p "$TARGET" 'has($p)' "$INSTANCES" >/dev/null || fail "unknown instance: $TARGET"
	PROJECTS=("$TARGET")
fi

field() { jq -r --arg p "$1" --arg f "$2" '.[$p][$f]' "$INSTANCES"; }
nc_name() { echo "mdb-e2e-$1-nc"; }
db_name() { echo "mdb-e2e-$1-db"; }

TMDB_API_KEY=${TMDB_API_KEY:-}
if [ -z "$TMDB_API_KEY" ] && [ -f .env.local ]; then
	TMDB_API_KEY=$(sed -n 's/^TMDB_API_KEY=//p' .env.local | head -n1)
fi

run_sql() { # usage: run_sql <project> <sql>
	local db
	db=$(field "$1" db)
	docker exec -i -e DB_KIND="$db" -e DB_HOST="$(db_name "$1")" -e DB_PASS="$DB_PASSWORD" -e SQL="$2" "$(nc_name "$1")" php -r '
		$pdo = match (getenv("DB_KIND")) {
			"sqlite" => new PDO("sqlite:/var/www/html/data/nextcloud.db"),
			"pgsql" => new PDO("pgsql:host=" . getenv("DB_HOST") . ";dbname=nextcloud", "postgres", getenv("DB_PASS")),
			default => new PDO("mysql:host=" . getenv("DB_HOST") . ";dbname=nextcloud", "root", getenv("DB_PASS")),
		};
		$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
		$pdo->exec(getenv("SQL"));
	'
}

wait_for() { # usage: wait_for <seconds> <description> <command...>
	local secs=$1 what=$2
	shift 2
	for _ in $(seq 1 "$((secs / 2))"); do
		"$@" >/dev/null 2>&1 && return 0
		sleep 2
	done
	fail "$what was not ready after ${secs} s"
}

# Settings, users and the TMDB key. Runs on every "up", so a key added to .env.local later
# or a changed setting reaches instances that already exist. Every step is idempotent.
configure() {
	local p=$1 nc
	nc=$(nc_name "$p")
	occ() { docker exec -u www-data "$nc" php occ "$@"; }
	# Nothing may cover the app on the first visit; weak test passwords must be accepted.
	for app in firstrunwizard password_policy nextcloud_announcements recommendations support; do
		occ app:disable "$app" >/dev/null 2>&1 || true
	done
	occ app:enable moviedb
	# Every run logs four users in again: Nextcloud's brute-force and rate-limit protection would
	# slow the logins down to minutes. Throwaway instances only.
	occ config:system:set auth.bruteforce.protection.enabled --value=false --type=boolean >/dev/null
	occ config:system:set ratelimit.protection.enabled --value=false --type=boolean >/dev/null
	# No cron container: background jobs only run when a test forces one (flow 33). With "ajax"
	# every page load would run jobs, e.g. TMDB refreshes of all imported shows.
	occ background:cron >/dev/null
	for u in "${USERS[@]}"; do
		occ user:info "$u" >/dev/null 2>&1 && continue
		docker exec -u www-data -e "OC_PASS=${u}_test_pw" "$nc" php occ user:add --password-from-env "$u" >/dev/null
	done
	# The "What's new" dialog would cover the app: mark every release as seen.
	# Through the app's API: occ would store the value with another type than the app reads.
	for u in admin "${USERS[@]}"; do
		local pw=$ADMIN_PASSWORD
		[ "$u" = admin ] || pw="${u}_test_pw"
		docker exec "$nc" curl -fsS -o /dev/null -X PUT -u "$u:$pw" -H 'OCS-APIRequest: true' \
			-H 'Content-Type: application/json' -d '{"lastSeenVersion":"999.0.0"}' \
			http://localhost/index.php/apps/moviedb/api/settings
	done
	if [ -n "$TMDB_API_KEY" ]; then
		for u in admin alice; do occ user:setting "$u" moviedb tmdb_api_key "$TMDB_API_KEY"; done
	else
		echo "   no TMDB_API_KEY in .env.local: the TMDB tests will be skipped"
	fi
}

up() {
	local p=$1 nc db image port occ
	nc=$(nc_name "$p"); db=$(field "$p" db); image=$(field "$p" image); port=$(field "$p" port)
	if docker inspect "$nc" >/dev/null 2>&1; then
		docker start "$nc" "$(db_name "$p")" >/dev/null 2>&1 || true
		echo "== $p: already set up, started on http://localhost:$port"
		wait_for 120 "Nextcloud ($p)" sh -c "docker exec -u www-data $nc php occ status 2>/dev/null | grep -q 'installed: true'"
		configure "$p"
		return
	fi
	echo "== $p: $image on $db, http://localhost:$port"
	docker network inspect "$NET" >/dev/null 2>&1 || docker network create "$NET" >/dev/null

	local env=(-e NEXTCLOUD_ADMIN_USER=admin -e "NEXTCLOUD_ADMIN_PASSWORD=$ADMIN_PASSWORD"
		-e "NEXTCLOUD_TRUSTED_DOMAINS=localhost localhost:$port")
	case "$db" in
	mysql)
		docker run -d --name "$(db_name "$p")" --network "$NET" \
			-e "MARIADB_ROOT_PASSWORD=$DB_PASSWORD" -e MARIADB_DATABASE=nextcloud "$MARIADB_IMAGE" >/dev/null
		wait_for 120 "MariaDB" docker exec "$(db_name "$p")" healthcheck.sh --connect --innodb_initialized
		env+=(-e "MYSQL_HOST=$(db_name "$p")" -e MYSQL_DATABASE=nextcloud -e MYSQL_USER=root -e "MYSQL_PASSWORD=$DB_PASSWORD")
		;;
	pgsql)
		docker run -d --name "$(db_name "$p")" --network "$NET" \
			-e POSTGRES_USER=postgres -e "POSTGRES_PASSWORD=$DB_PASSWORD" -e POSTGRES_DB=nextcloud "$POSTGRES_IMAGE" >/dev/null
		wait_for 120 "PostgreSQL" docker exec "$(db_name "$p")" pg_isready -h 127.0.0.1 -U postgres -d nextcloud
		env+=(-e "POSTGRES_HOST=$(db_name "$p")" -e POSTGRES_DB=nextcloud -e POSTGRES_USER=postgres -e "POSTGRES_PASSWORD=$DB_PASSWORD")
		;;
	sqlite)
		env+=(-e SQLITE_DATABASE=nextcloud)
		;;
	esac

	docker run -d --name "$nc" --network "$NET" -p "$port:80" "${env[@]}" \
		-v "$REPO:/var/www/html/custom_apps/moviedb:ro" "$image" >/dev/null
	occ() { docker exec -u www-data "$nc" php occ "$@"; }
	wait_for 600 "Nextcloud ($p)" sh -c "docker exec -u www-data $nc php occ status 2>/dev/null | grep -q 'installed: true'"
	# "installed" shows up while the entrypoint may still write to the database (SQLite: "database is locked").
	sleep 10

	configure "$p"
	echo "   ready: admin/$ADMIN_PASSWORD, ${USERS[*]} with <name>_test_pw"
}

reset() {
	local p=$1
	echo "== $p: deleting MovieDB data"
	# Children first, so foreign keys (where the engine enforces them) never block.
	for t in moviedb_episodes moviedb_movie_watches moviedb_quiz_results moviedb_import_locks \
		moviedb_series moviedb_movies moviedb_watchlist moviedb_library_members moviedb_libraries; do
		run_sql "$p" "DELETE FROM oc_$t"
	done
}

down() {
	local p=$1
	echo "== $p: removing"
	docker rm -fv "$(nc_name "$p")" "$(db_name "$p")" >/dev/null 2>&1 || true
}

for p in "${PROJECTS[@]}"; do "$ACTION" "$p"; done
if [ "$ACTION" = down ] && [ -z "$(docker ps -aq --filter "name=^mdb-e2e-")" ]; then
	docker network rm "$NET" >/dev/null 2>&1 || true
fi
