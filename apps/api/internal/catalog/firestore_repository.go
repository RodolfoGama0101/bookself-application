package catalog

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"cloud.google.com/go/firestore"
	"google.golang.org/api/iterator"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type FirestoreRepository struct {
	client *firestore.Client
}

func NewFirestoreRepository(client *firestore.Client) *FirestoreRepository {
	return &FirestoreRepository{client: client}
}

type fsMediaDetails struct {
	Creator        *string `firestore:"creator"`
	ReleaseYear    *int    `firestore:"releaseYear"`
	RuntimeMinutes *int    `firestore:"runtimeMinutes"`
	TotalEpisodes  *int    `firestore:"totalEpisodes"`
	CurrentEpisode *int    `firestore:"currentEpisode"`
	Album          *string `firestore:"album"`
	TotalTracks    *int    `firestore:"totalTracks"`
}

type fsMediaDoc struct {
	Type          string         `firestore:"type"`
	Title         string         `firestore:"title"`
	TitleLower    string         `firestore:"titleLower"`
	CoverURL      *string        `firestore:"coverUrl"`
	Status        string         `firestore:"status"`
	Rating        *int           `firestore:"rating"`
	Tags          []string       `firestore:"tags"`
	CollectionIDs []string       `firestore:"collectionIds"`
	Notes         string         `firestore:"notes"`
	Details       fsMediaDetails `firestore:"details"`
	CreatedAt     time.Time      `firestore:"createdAt"`
	UpdatedAt     time.Time      `firestore:"updatedAt"`
}

func (r *FirestoreRepository) mediaCollection(uid string) *firestore.CollectionRef {
	return r.client.Collection("users").Doc(uid).Collection("mediaItems")
}

func docToMediaItem(id string, d fsMediaDoc) MediaItem {
	tags := d.Tags
	if tags == nil {
		tags = []string{}
	}
	colIDs := d.CollectionIDs
	if colIDs == nil {
		colIDs = []string{}
	}

	return MediaItem{
		ID:            id,
		Type:          MediaType(d.Type),
		Title:         d.Title,
		CoverURL:      d.CoverURL,
		Status:        MediaStatus(d.Status),
		Rating:        d.Rating,
		Tags:          tags,
		CollectionIDs: colIDs,
		Notes:         d.Notes,
		Details: MediaDetails{
			Creator:        d.Details.Creator,
			ReleaseYear:    d.Details.ReleaseYear,
			RuntimeMinutes: d.Details.RuntimeMinutes,
			TotalEpisodes:  d.Details.TotalEpisodes,
			CurrentEpisode: d.Details.CurrentEpisode,
			Album:          d.Details.Album,
			TotalTracks:    d.Details.TotalTracks,
		},
		CreatedAt: d.CreatedAt,
		UpdatedAt: d.UpdatedAt,
	}
}

func (r *FirestoreRepository) List(ctx context.Context, uid string, params ListParams) (ListResult, error) {
	limit := params.Limit
	if limit <= 0 {
		limit = 20
	}
	if limit > 50 {
		limit = 50
	}

	q := r.mediaCollection(uid).Query
	if params.Type != nil {
		q = q.Where("type", "==", string(*params.Type))
	} else {
		q = q.Where("type", "in", []string{
			string(MediaTypeMovie),
			string(MediaTypeSeries),
			string(MediaTypeMusic),
		})
	}
	if params.Status != nil {
		q = q.Where("status", "==", string(*params.Status))
	}
	q = q.OrderBy("updatedAt", firestore.Desc)

	if params.Cursor != "" {
		cursorSnap, err := r.mediaCollection(uid).Doc(params.Cursor).Get(ctx)
		if err == nil {
			q = q.StartAfter(cursorSnap)
		}
	}

	qLower := strings.ToLower(strings.TrimSpace(params.Query))

	iter := q.Documents(ctx)
	defer iter.Stop()

	items := make([]MediaItem, 0, limit)
	var nextCursor *string

	for {
		doc, err := iter.Next()
		if err == iterator.Done {
			break
		}
		if err != nil {
			return ListResult{}, fmt.Errorf("iterate media items: %w", err)
		}

		var d fsMediaDoc
		if err := doc.DataTo(&d); err != nil {
			return ListResult{}, fmt.Errorf("decode media item %s: %w", doc.Ref.ID, err)
		}

		item := docToMediaItem(doc.Ref.ID, d)
		if qLower != "" {
			matchesTitle := strings.Contains(strings.ToLower(item.Title), qLower)
			matchesCreator := item.Details.Creator != nil && strings.Contains(strings.ToLower(*item.Details.Creator), qLower)
			if !matchesTitle && !matchesCreator {
				continue
			}
		}

		if len(items) < limit {
			items = append(items, item)
		} else {
			lastID := items[len(items)-1].ID
			nextCursor = &lastID
			break
		}
	}

	return ListResult{
		Items:      items,
		NextCursor: nextCursor,
	}, nil
}

func (r *FirestoreRepository) Create(ctx context.Context, uid string, input CreateMediaInput) (MediaItem, error) {
	if input.CurrentEpisode != nil && input.TotalEpisodes != nil && *input.CurrentEpisode > *input.TotalEpisodes {
		return MediaItem{}, ErrInvalidEpisodeProgress
	}

	now := time.Now().UTC()
	docRef := r.mediaCollection(uid).NewDoc()

	tags := slices.Clone(input.Tags)
	if tags == nil {
		tags = []string{}
	}

	d := fsMediaDoc{
		Type:          string(input.Type),
		Title:         input.Title,
		TitleLower:    strings.ToLower(input.Title),
		CoverURL:      input.CoverURL,
		Status:        string(input.Status),
		Rating:        nil,
		Tags:          tags,
		CollectionIDs: []string{},
		Notes:         input.Notes,
		Details: fsMediaDetails{
			Creator:        input.Creator,
			ReleaseYear:    input.ReleaseYear,
			RuntimeMinutes: input.RuntimeMinutes,
			TotalEpisodes:  input.TotalEpisodes,
			CurrentEpisode: input.CurrentEpisode,
			Album:          input.Album,
			TotalTracks:    input.TotalTracks,
		},
		CreatedAt: now,
		UpdatedAt: now,
	}

	if _, err := docRef.Set(ctx, d); err != nil {
		return MediaItem{}, fmt.Errorf("create media item in firestore: %w", err)
	}

	return docToMediaItem(docRef.ID, d), nil
}

func (r *FirestoreRepository) Update(ctx context.Context, uid, itemID string, input UpdateMediaInput) (MediaItem, error) {
	docRef := r.mediaCollection(uid).Doc(itemID)
	snap, err := docRef.Get(ctx)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return MediaItem{}, ErrMediaNotFound
		}
		return MediaItem{}, fmt.Errorf("get media item %s: %w", itemID, err)
	}

	var d fsMediaDoc
	if err := snap.DataTo(&d); err != nil {
		return MediaItem{}, fmt.Errorf("decode media item %s: %w", itemID, err)
	}
	if !IsValidCatalogMediaType(MediaType(d.Type)) {
		return MediaItem{}, ErrMediaNotFound
	}

	if input.Title != nil {
		d.Title = *input.Title
		d.TitleLower = strings.ToLower(*input.Title)
	}
	if input.CoverURL != nil {
		d.CoverURL = *input.CoverURL
	}
	if input.Status != nil {
		d.Status = string(*input.Status)
	}
	if input.Rating != nil {
		d.Rating = *input.Rating
	}
	if input.Creator != nil {
		d.Details.Creator = *input.Creator
	}
	if input.ReleaseYear != nil {
		d.Details.ReleaseYear = *input.ReleaseYear
	}
	if input.RuntimeMinutes != nil {
		d.Details.RuntimeMinutes = *input.RuntimeMinutes
	}
	if input.TotalEpisodes != nil {
		d.Details.TotalEpisodes = *input.TotalEpisodes
	}
	if input.CurrentEpisode != nil {
		d.Details.CurrentEpisode = *input.CurrentEpisode
	}
	if d.Details.CurrentEpisode != nil && d.Details.TotalEpisodes != nil &&
		*d.Details.CurrentEpisode > *d.Details.TotalEpisodes {
		return MediaItem{}, ErrInvalidEpisodeProgress
	}
	if input.Album != nil {
		d.Details.Album = *input.Album
	}
	if input.TotalTracks != nil {
		d.Details.TotalTracks = *input.TotalTracks
	}
	if input.Tags != nil {
		d.Tags = slices.Clone(*input.Tags)
	}
	if input.Notes != nil {
		d.Notes = *input.Notes
	}

	d.UpdatedAt = time.Now().UTC()
	if _, err := docRef.Set(ctx, d); err != nil {
		return MediaItem{}, fmt.Errorf("update media item %s: %w", itemID, err)
	}

	return docToMediaItem(itemID, d), nil
}

func (r *FirestoreRepository) Delete(ctx context.Context, uid, itemID string) error {
	docRef := r.mediaCollection(uid).Doc(itemID)
	snap, err := docRef.Get(ctx)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return ErrMediaNotFound
		}
		return fmt.Errorf("check media item %s: %w", itemID, err)
	}

	var d fsMediaDoc
	if err := snap.DataTo(&d); err != nil {
		return fmt.Errorf("decode media item %s: %w", itemID, err)
	}
	if !IsValidCatalogMediaType(MediaType(d.Type)) {
		return ErrMediaNotFound
	}

	if _, err := docRef.Delete(ctx); err != nil {
		return fmt.Errorf("delete media item %s: %w", itemID, err)
	}
	return nil
}
