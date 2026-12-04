package collections

import (
	"context"
	"fmt"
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

type fsCollectionDoc struct {
	Name         string    `firestore:"name"`
	Description  string    `firestore:"description"`
	AllowedTypes []string  `firestore:"allowedTypes"`
	ItemCount    int       `firestore:"itemCount"`
	CreatedAt    time.Time `firestore:"createdAt"`
	UpdatedAt    time.Time `firestore:"updatedAt"`
}

func (r *FirestoreRepository) collectionsRef(uid string) *firestore.CollectionRef {
	return r.client.Collection("users").Doc(uid).Collection("collections")
}

func (r *FirestoreRepository) List(ctx context.Context, uid string) ([]Collection, error) {
	iter := r.collectionsRef(uid).OrderBy("createdAt", firestore.Desc).Documents(ctx)
	defer iter.Stop()

	items := make([]Collection, 0)
	for {
		doc, err := iter.Next()
		if err == iterator.Done {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("iterate collections: %w", err)
		}
		var d fsCollectionDoc
		if err := doc.DataTo(&d); err != nil {
			return nil, fmt.Errorf("decode collection %s: %w", doc.Ref.ID, err)
		}
		allowed := d.AllowedTypes
		if allowed == nil {
			allowed = []string{}
		}
		items = append(items, Collection{
			ID:           doc.Ref.ID,
			Name:         d.Name,
			Description:  d.Description,
			AllowedTypes: allowed,
			ItemCount:    d.ItemCount,
			CreatedAt:    d.CreatedAt,
			UpdatedAt:    d.UpdatedAt,
		})
	}
	return items, nil
}

func (r *FirestoreRepository) Create(ctx context.Context, uid, name, description string) (Collection, error) {
	now := time.Now().UTC()
	docRef := r.collectionsRef(uid).NewDoc()

	d := fsCollectionDoc{
		Name:         name,
		Description:  description,
		AllowedTypes: []string{},
		ItemCount:    0,
		CreatedAt:    now,
		UpdatedAt:    now,
	}

	if _, err := docRef.Set(ctx, d); err != nil {
		return Collection{}, fmt.Errorf("create collection in firestore: %w", err)
	}

	return Collection{
		ID:           docRef.ID,
		Name:         d.Name,
		Description:  d.Description,
		AllowedTypes: d.AllowedTypes,
		ItemCount:    d.ItemCount,
		CreatedAt:    d.CreatedAt,
		UpdatedAt:    d.UpdatedAt,
	}, nil
}

func (r *FirestoreRepository) Delete(ctx context.Context, uid, collectionID string) error {
	docRef := r.collectionsRef(uid).Doc(collectionID)
	return r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		if _, err := tx.Get(docRef); err != nil {
			if status.Code(err) == codes.NotFound {
				return ErrCollectionNotFound
			}
			return fmt.Errorf("check collection %s: %w", collectionID, err)
		}

		if err := tx.Delete(docRef); err != nil {
			return fmt.Errorf("delete collection %s: %w", collectionID, err)
		}
		return nil
	})
}
