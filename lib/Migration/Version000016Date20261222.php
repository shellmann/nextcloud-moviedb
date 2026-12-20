<?php

declare(strict_types=1);

namespace OCA\MovieDB\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * v1.15 — moviedb_watchlist.release_region_checked (#183).
 *
 * Whether the daily release date check has looked up a film with the country of the member who
 * added it. A film that came out long ago is not asked again, but its date in that country may
 * still lie ahead; until this flag is set (and again after the member changes the country) the
 * film stays due once. NULL counts as "not checked". One added column on one table, safe for
 * SQLite batch mode and can be re-run.
 */
class Version000016Date20261222 extends SimpleMigrationStep {

    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();
        if (!$schema->hasTable('moviedb_watchlist')) {
            return null;
        }

        $table = $schema->getTable('moviedb_watchlist');
        if ($table->hasColumn('release_region_checked')) {
            return null;
        }

        $table->addColumn('release_region_checked', Types::BOOLEAN, ['notnull' => false, 'default' => false]);

        return $schema;
    }
}
