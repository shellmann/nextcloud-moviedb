<?php

declare(strict_types=1);

namespace OCA\MovieDB\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * v1.15 — moviedb_watchlist.release_region_gen / release_region_checked_gen (#183).
 *
 * The daily release date check looks a film up in the country of the member who added it.
 * A film that came out long ago is not asked again, but its date in that country may differ,
 * so it stays due until release_region_checked_gen equals release_region_gen. The generation
 * is bumped when the member changes the country; the check stores the generation it read
 * when it started, and only if it is still current, so a change made during a lookup is
 * never lost. Two added columns on one table, safe for SQLite batch mode and can be re-run.
 */
class Version000016Date20261222 extends SimpleMigrationStep {

    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();
        if (!$schema->hasTable('moviedb_watchlist')) {
            return null;
        }

        $table = $schema->getTable('moviedb_watchlist');
        $changed = false;
        if (!$table->hasColumn('release_region_gen')) {
            $table->addColumn('release_region_gen', Types::INTEGER, ['notnull' => true, 'default' => 0]);
            $changed = true;
        }
        if (!$table->hasColumn('release_region_checked_gen')) {
            $table->addColumn('release_region_checked_gen', Types::INTEGER, ['notnull' => false]);
            $changed = true;
        }

        return $changed ? $schema : null;
    }
}
