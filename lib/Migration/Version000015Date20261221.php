<?php

declare(strict_types=1);

namespace OCA\MovieDB\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * v1.15 — moviedb_episodes.watched_at: the day an episode was watched (#194).
 *
 * A nullable DATE like moviedb_movie_watches.watched_at. Episodes watched before
 * this version keep NULL (the day is unknown); they are not guessed from updated_at.
 * One added column on one table, so the step is safe for SQLite batch mode and
 * can be re-run.
 */
class Version000015Date20261221 extends SimpleMigrationStep {

    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();
        if (!$schema->hasTable('moviedb_episodes')) {
            return null;
        }

        $table = $schema->getTable('moviedb_episodes');
        if ($table->hasColumn('watched_at')) {
            return null;
        }

        $table->addColumn('watched_at', Types::DATE, ['notnull' => false]);

        return $schema;
    }
}
