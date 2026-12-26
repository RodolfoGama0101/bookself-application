package bible

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/pagination"
	"google.golang.org/api/iterator"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type fsNoteDoc struct {
	BookCode  string    `firestore:"bookCode"`
	Chapter   int       `firestore:"chapter"`
	Verse     *string   `firestore:"verse,omitempty"`
	VerseText *string   `firestore:"verseText,omitempty"`
	Note      string    `firestore:"note"`
	CreatedAt time.Time `firestore:"createdAt"`
	UpdatedAt time.Time `firestore:"updatedAt"`
}

func (r *FirestoreRepository) notesCollection(uid string) *firestore.CollectionRef {
	return r.client.Collection("users").Doc(uid).Collection("bibleNotes")
}

func docToNote(id string, d fsNoteDoc) Note {
	return cloneNote(Note{
		ID:        id,
		BookCode:  d.BookCode,
		Chapter:   d.Chapter,
		Verse:     d.Verse,
		VerseText: d.VerseText,
		Note:      d.Note,
		CreatedAt: d.CreatedAt,
		UpdatedAt: d.UpdatedAt,
	})
}

func (r *FirestoreRepository) ListNotes(ctx context.Context, uid string, params ListNotesParams) (ListNotesResult, error) {
	bookCode := strings.ToUpper(strings.TrimSpace(params.BookCode))
	chapter := params.Chapter
	if bookCode != "" {
		if _, ok := BookChapters[bookCode]; !ok {
			return ListNotesResult{}, fmt.Errorf("%w: unknown bookCode %s", ErrInvalidChapter, bookCode)
		}
		if chapter > 0 && !IsValidChapter(bookCode, chapter) {
			return ListNotesResult{}, fmt.Errorf("%w: %s %d", ErrInvalidChapter, bookCode, chapter)
		}
	} else if chapter > 0 {
		return ListNotesResult{}, fmt.Errorf("%w: chapter filter requires bookCode", ErrInvalidChapter)
	}

	limit := normalizeNoteLimit(params.Limit)
	filterHash := notesFilterHash(bookCode, chapter)
	var cur pagination.Cursor
	hasCursor := false
	if strings.TrimSpace(params.Cursor) != "" {
		var err error
		cur, err = pagination.DecodeCursor(params.Cursor, filterHash)
		if err != nil {
			return ListNotesResult{}, ErrInvalidNoteCursor
		}
		hasCursor = true
	}

	q := r.notesCollection(uid).Query
	if bookCode != "" {
		q = q.Where("bookCode", "==", bookCode)
	}
	if chapter > 0 {
		q = q.Where("chapter", "==", chapter)
	}
	q = q.OrderBy("createdAt", firestore.Desc).OrderBy(firestore.DocumentID, firestore.Desc)
	if hasCursor {
		q = q.StartAfter(cur.Time(), cur.ID)
	}
	q = q.Limit(limit + 1)

	iter := q.Documents(ctx)
	defer iter.Stop()

	items := make([]Note, 0, limit)
	var nextCursor *string
	for {
		doc, err := iter.Next()
		if errors.Is(err, iterator.Done) {
			break
		}
		if err != nil {
			return ListNotesResult{}, fmt.Errorf("iterate bible notes: %w", err)
		}
		r.readCount.Add(1)

		var d fsNoteDoc
		if err := doc.DataTo(&d); err != nil {
			return ListNotesResult{}, fmt.Errorf("decode bible note %s: %w", doc.Ref.ID, err)
		}
		note := docToNote(doc.Ref.ID, d)
		if len(items) < limit {
			items = append(items, note)
		} else {
			last := items[len(items)-1]
			encoded := pagination.EncodeCursor(last.CreatedAt, last.ID, filterHash)
			nextCursor = &encoded
			break
		}
	}

	return ListNotesResult{
		Items:      items,
		NextCursor: nextCursor,
	}, nil
}

func (r *FirestoreRepository) CreateNote(ctx context.Context, uid string, input CreateNoteInput) (Note, error) {
	normalized, err := ValidateCreateNoteInput(input)
	if err != nil {
		return Note{}, err
	}

	var result Note
	err = r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		var (
			idempRef *firestore.DocumentRef
			idempKey string
			reqHash  string
		)
		if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
			var hashErr error
			reqHash, hashErr = idempotency.HashPayload(normalized)
			if hashErr != nil {
				return hashErr
			}
			idempKey = key
			idempRef = idempotency.Collection(r.client, uid).Doc(idempotency.DocID("bible.createNote", key))
			r.readCount.Add(1)
			rec, hit, checkErr := idempotency.CheckInTx(tx, idempRef, reqHash)
			if checkErr != nil {
				return checkErr
			}
			if hit {
				decoded, decErr := idempotency.DecodeResponse[Note](rec)
				if decErr != nil {
					return decErr
				}
				result = decoded
				return nil
			}
		}

		now := r.now().UTC()
		docRef := r.notesCollection(uid).NewDoc()
		doc := fsNoteDoc{
			BookCode:  normalized.BookCode,
			Chapter:   normalized.Chapter,
			Verse:     normalized.Verse,
			VerseText: normalized.VerseText,
			Note:      normalized.Note,
			CreatedAt: now,
			UpdatedAt: now,
		}
		if err := tx.Set(docRef, doc); err != nil {
			return fmt.Errorf("create bible note: %w", err)
		}
		note := docToNote(docRef.ID, doc)
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, "bible.createNote", reqHash, docRef.ID, note, now); err != nil {
				return err
			}
		}
		result = note
		return nil
	})
	if err != nil {
		return Note{}, err
	}
	return result, nil
}

func (r *FirestoreRepository) DeleteNote(ctx context.Context, uid, noteID string) error {
	op := "bible.deleteNote:" + noteID
	return r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		var (
			idempRef *firestore.DocumentRef
			idempKey string
			reqHash  string
		)
		if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
			var hashErr error
			reqHash, hashErr = idempotency.HashPayload(noteID)
			if hashErr != nil {
				return hashErr
			}
			idempKey = key
			idempRef = idempotency.Collection(r.client, uid).Doc(idempotency.DocID(op, key))
			r.readCount.Add(1)
			_, hit, checkErr := idempotency.CheckInTx(tx, idempRef, reqHash)
			if checkErr != nil {
				return checkErr
			}
			if hit {
				return nil
			}
		}

		docRef := r.notesCollection(uid).Doc(noteID)
		r.readCount.Add(1)
		snap, err := tx.Get(docRef)
		if err != nil {
			if status.Code(err) == codes.NotFound {
				return ErrNoteNotFound
			}
			return fmt.Errorf("get bible note %s: %w", noteID, err)
		}
		if !snap.Exists() {
			return ErrNoteNotFound
		}

		if err := tx.Delete(docRef); err != nil {
			return fmt.Errorf("delete bible note %s: %w", noteID, err)
		}
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, noteID, nil, r.now().UTC()); err != nil {
				return err
			}
		}
		return nil
	})
}
