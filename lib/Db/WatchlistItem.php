<?php

declare(strict_types=1);

namespace OCA\MovieDB\Db;

use JsonSerializable;
use OCP\AppFramework\Db\Entity;

/**
 * @method int getId()
 * @method void setId(int $id)
 * @method string getUserId()
 * @method void setUserId(string $userId)
 * @method int|null getTmdbId()
 * @method void setTmdbId(?int $tmdbId)
 * @method string getTitle()
 * @method void setTitle(string $title)
 * @method string|null getPosterPath()
 * @method void setPosterPath(?string $posterPath)
 * @method string|null getOverview()
 * @method void setOverview(?string $overview)
 * @method array|null getGenreIds()
 * @method void setGenreIds(?array $genreIds)
 * @method string|null getReleaseDate()
 * @method void setReleaseDate(?string $releaseDate)
 * @method string getAddedAt()
 * @method void setAddedAt(string $addedAt)
 * @method int getPriority()
 * @method void setPriority(int $priority)
 * @method string|null getNotes()
 * @method void setNotes(?string $notes)
 * @method string getMediaType()
 * @method void setMediaType(string $mediaType)
 * @method string|null getReleaseDateChangedAt()
 * @method void setReleaseDateChangedAt(?string $releaseDateChangedAt)
 * @method void setReleaseCheckedAt(?string $releaseCheckedAt)
 * @method int getReleaseRegionGen()
 * @method void setReleaseRegionGen(int $releaseRegionGen)
 * @method int|null getReleaseRegionCheckedGen()
 * @method void setReleaseRegionCheckedGen(?int $releaseRegionCheckedGen)
 * @method int|null getLibraryId()
 * @method void setLibraryId(?int $libraryId)
 * @method ?string getReleaseNotifiedAt()
 * @method void setReleaseNotifiedAt(?string $releaseNotifiedAt)
 */
class WatchlistItem extends Entity implements JsonSerializable {
    /** How long the "New date" badge stays after a release date was set or moved. */
    public const NEWS_DAYS = 30;

    protected string $userId = '';
    protected ?int $libraryId = null;
    protected ?int $tmdbId = null;
    protected string $title = '';
    protected ?string $posterPath = null;
    protected ?string $overview = null;
    protected ?array $genreIds = null;
    protected ?string $releaseDate = null;
    protected ?string $releaseDateChangedAt = null;
    protected string $addedAt = '';
    protected int $priority = 0;
    protected ?string $notes = null;
    protected string $mediaType = 'movie';
    protected ?string $releaseNotifiedAt = null;
    protected ?string $releaseCheckedAt = null;
    protected int $releaseRegionGen = 0;
    protected ?int $releaseRegionCheckedGen = null;

    public function __construct() {
        $this->addType('id', 'integer');
        $this->addType('libraryId', 'integer');
        $this->addType('tmdbId', 'integer');
        $this->addType('genreIds', 'json');
        $this->addType('priority', 'integer');
        $this->addType('releaseRegionGen', 'integer');
        $this->addType('releaseRegionCheckedGen', 'integer');
    }

    /** True while a release date set or moved by the TMDB check is recent news. */
    public function hasReleaseDateNews(): bool {
        if ($this->releaseDateChangedAt === null) {
            return false;
        }
        $since = (new \DateTime())->modify('-' . self::NEWS_DAYS . ' days')->format('Y-m-d H:i:s');
        return $this->releaseDateChangedAt >= $since;
    }

    public function jsonSerialize(): array {
        return [
            'id' => $this->id,
            'userId' => $this->userId,
            'libraryId' => $this->libraryId,
            'tmdbId' => $this->tmdbId,
            'title' => $this->title,
            'posterPath' => $this->posterPath,
            'overview' => $this->overview,
            'genreIds' => $this->genreIds,
            'releaseDate' => $this->releaseDate,
            'releaseDateNews' => $this->hasReleaseDateNews(),
            'addedAt' => $this->addedAt,
            'priority' => $this->priority,
            'notes' => $this->notes,
            'mediaType' => $this->mediaType,
        ];
    }
}
