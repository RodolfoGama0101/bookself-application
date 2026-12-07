package collections

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

type fakeMemberItem struct {
	id            string
	mediaType     catalog.MediaType
	title         string
	status        catalog.MediaStatus
	collectionIDs []string
	updatedAt     time.Time
}

type fakeMemberStore struct {
	items map[string]map[string]*fakeMemberItem
}

func newFakeMemberStore() *fakeMemberStore {
	return &fakeMemberStore{
		items: make(map[string]map[string]*fakeMemberItem),
	}
}

func (s *fakeMemberStore) put(uid string, item *fakeMemberItem) {
	if s.items[uid] == nil {
		s.items[uid] = make(map[string]*fakeMemberItem)
	}
	s.items[uid][item.id] = item
}

func (s *fakeMemberStore) ListByCollection(uid, collectionID string) []CollectionMemberItem {
	var out []CollectionMemberItem
	for _, it := range s.items[uid] {
		if !slices.Contains(it.collectionIDs, collectionID) {
			continue
		}
		out = append(out, CollectionMemberItem{
			ID:            it.id,
			Type:          it.mediaType,
			Title:         it.title,
			Status:        it.status,
			Tags:          []string{},
			CollectionIDs: slices.Clone(it.collectionIDs),
			Notes:         "",
			CreatedAt:     it.updatedAt,
			UpdatedAt:     it.updatedAt,
		})
	}
	return out
}

func (s *fakeMemberStore) AddCollection(uid, itemID, collectionID string, allowedTypes []catalog.MediaType, maxCollections int) (bool, []string, error) {
	it, ok := s.items[uid][itemID]
	if !ok {
		return false, nil, ErrItemNotFound
	}
	if len(allowedTypes) > 0 && !slices.Contains(allowedTypes, it.mediaType) {
		return false, nil, ErrMediaTypeNotAllowed
	}
	if slices.Contains(it.collectionIDs, collectionID) {
		return false, slices.Clone(it.collectionIDs), nil
	}
	if maxCollections > 0 && len(it.collectionIDs) >= maxCollections {
		return false, nil, ErrTooManyCollections
	}
	it.collectionIDs = append(it.collectionIDs, collectionID)
	return true, slices.Clone(it.collectionIDs), nil
}

func (s *fakeMemberStore) RemoveCollection(uid, itemID, collectionID string) (bool, []string, error) {
	it, ok := s.items[uid][itemID]
	if !ok {
		return false, nil, ErrItemNotFound
	}
	if !slices.Contains(it.collectionIDs, collectionID) {
		return false, slices.Clone(it.collectionIDs), nil
	}
	next := make([]string, 0, len(it.collectionIDs))
	for _, id := range it.collectionIDs {
		if id != collectionID {
			next = append(next, id)
		}
	}
	it.collectionIDs = next
	return true, slices.Clone(next), nil
}

func (s *fakeMemberStore) RemoveCollectionFromAll(uid, collectionID string) {
	for _, it := range s.items[uid] {
		next := make([]string, 0, len(it.collectionIDs))
		for _, id := range it.collectionIDs {
			if id != collectionID {
				next = append(next, id)
			}
		}
		it.collectionIDs = next
	}
}

func newTestRouter(repo Repository) http.Handler {
	handler := NewHandler(repo)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/collections", handler.List)
	mux.HandleFunc("POST /v1/collections", handler.Create)
	mux.HandleFunc("GET /v1/collections/{collectionId}", handler.GetByID)
	mux.HandleFunc("PATCH /v1/collections/{collectionId}", handler.Update)
	mux.HandleFunc("DELETE /v1/collections/{collectionId}", handler.Delete)
	mux.HandleFunc("GET /v1/collections/{collectionId}/items", handler.ListItems)
	mux.HandleFunc("PUT /v1/collections/{collectionId}/items/{itemId}", handler.AddItem)
	mux.HandleFunc("DELETE /v1/collections/{collectionId}/items/{itemId}", handler.RemoveItem)
	return httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(
		httpapi.IdempotencyKey()(mux),
	)
}

func TestCollectionsHandlersLifecycleAndMembership(t *testing.T) {
	repo := NewMemoryRepository()
	store := newFakeMemberStore()
	repo.SetMemberStore(store)

	now := time.Now().UTC().Truncate(time.Microsecond)
	book := &fakeMemberItem{
		id:        "book-1",
		mediaType: catalog.MediaTypeBook,
		title:     "O Peregrino",
		status:    catalog.StatusInProgress,
		updatedAt: now,
	}
	movie := &fakeMemberItem{
		id:        "movie-1",
		mediaType: catalog.MediaTypeMovie,
		title:     "Interestelar",
		status:    catalog.StatusCompleted,
		updatedAt: now.Add(time.Second),
	}
	store.put("user-1", book)
	store.put("user-1", movie)

	router := newTestRouter(repo)

	// Create mixed collection with idempotency key
	createReq := httptest.NewRequest(
		http.MethodPost,
		"/v1/collections",
		bytes.NewBufferString(`{"name":"Favoritos","description":"Livros e filmes especiais"}`),
	)
	createReq.Header.Set("Authorization", "Bearer dev:user-1")
	createReq.Header.Set("Idempotency-Key", "col-create-1")
	createRec := httptest.NewRecorder()
	router.ServeHTTP(createRec, createReq)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create status = %d, want 201 (%s)", createRec.Code, createRec.Body.String())
	}

	var fav Collection
	if err := json.NewDecoder(createRec.Body).Decode(&fav); err != nil {
		t.Fatalf("decode collection: %v", err)
	}
	if fav.Status != StatusActive || fav.ItemCount != 0 || len(fav.AllowedTypes) != 0 {
		t.Fatalf("unexpected created collection: %+v", fav)
	}

	// Idempotency replay with same key & payload returns same collection
	replayReq := httptest.NewRequest(
		http.MethodPost,
		"/v1/collections",
		bytes.NewBufferString(`{"name":"Favoritos","description":"Livros e filmes especiais"}`),
	)
	replayReq.Header.Set("Authorization", "Bearer dev:user-1")
	replayReq.Header.Set("Idempotency-Key", "col-create-1")
	replayRec := httptest.NewRecorder()
	router.ServeHTTP(replayRec, replayReq)
	if replayRec.Code != http.StatusCreated {
		t.Fatalf("replay status = %d, want 201", replayRec.Code)
	}
	var replayed Collection
	_ = json.NewDecoder(replayRec.Body).Decode(&replayed)
	if replayed.ID != fav.ID {
		t.Fatalf("replay returned id %q, want %q", replayed.ID, fav.ID)
	}

	// Idempotency conflict with different payload returns 409
	conflictReq := httptest.NewRequest(
		http.MethodPost,
		"/v1/collections",
		bytes.NewBufferString(`{"name":"Outro Nome","description":""}`),
	)
	conflictReq.Header.Set("Authorization", "Bearer dev:user-1")
	conflictReq.Header.Set("Idempotency-Key", "col-create-1")
	conflictRec := httptest.NewRecorder()
	router.ServeHTTP(conflictRec, conflictReq)
	if conflictRec.Code != http.StatusConflict {
		t.Fatalf("idempotency conflict status = %d, want 409", conflictRec.Code)
	}

	// Create second collection restricted to books only
	booksOnlyReq := httptest.NewRequest(
		http.MethodPost,
		"/v1/collections",
		bytes.NewBufferString(`{"name":"Só Livros","allowedTypes":["book"]}`),
	)
	booksOnlyReq.Header.Set("Authorization", "Bearer dev:user-1")
	booksOnlyRec := httptest.NewRecorder()
	router.ServeHTTP(booksOnlyRec, booksOnlyReq)
	if booksOnlyRec.Code != http.StatusCreated {
		t.Fatalf("create booksOnly status = %d, want 201", booksOnlyRec.Code)
	}
	var booksOnly Collection
	_ = json.NewDecoder(booksOnlyRec.Body).Decode(&booksOnly)

	// Add book + movie to Favoritos
	for _, itemID := range []string{"book-1", "movie-1"} {
		req := httptest.NewRequest(http.MethodPut, "/v1/collections/"+fav.ID+"/items/"+itemID, nil)
		req.Header.Set("Authorization", "Bearer dev:user-1")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("add %s status = %d, want 200 (%s)", itemID, rec.Code, rec.Body.String())
		}
	}

	// Re-adding book-1 must be idempotent and keep itemCount at 2
	reAddReq := httptest.NewRequest(http.MethodPut, "/v1/collections/"+fav.ID+"/items/book-1", nil)
	reAddReq.Header.Set("Authorization", "Bearer dev:user-1")
	reAddRec := httptest.NewRecorder()
	router.ServeHTTP(reAddRec, reAddReq)
	if reAddRec.Code != http.StatusOK {
		t.Fatalf("re-add status = %d, want 200", reAddRec.Code)
	}
	var membership MembershipResult
	_ = json.NewDecoder(reAddRec.Body).Decode(&membership)
	if membership.Collection.ItemCount != 2 {
		t.Fatalf("itemCount after duplicate add = %d, want 2", membership.Collection.ItemCount)
	}

	// Add book-1 to second collection as well (multi-collection membership)
	addSecondReq := httptest.NewRequest(http.MethodPut, "/v1/collections/"+booksOnly.ID+"/items/book-1", nil)
	addSecondReq.Header.Set("Authorization", "Bearer dev:user-1")
	addSecondRec := httptest.NewRecorder()
	router.ServeHTTP(addSecondRec, addSecondReq)
	if addSecondRec.Code != http.StatusOK {
		t.Fatalf("add book to second collection status = %d, want 200", addSecondRec.Code)
	}
	var secondMembership MembershipResult
	_ = json.NewDecoder(addSecondRec.Body).Decode(&secondMembership)
	if len(secondMembership.CollectionIDs) != 2 {
		t.Fatalf("book collectionIds len = %d, want 2 (%v)", len(secondMembership.CollectionIDs), secondMembership.CollectionIDs)
	}

	// Adding movie-1 to booksOnly must fail with 400 validation_error
	disallowedReq := httptest.NewRequest(http.MethodPut, "/v1/collections/"+booksOnly.ID+"/items/movie-1", nil)
	disallowedReq.Header.Set("Authorization", "Bearer dev:user-1")
	disallowedRec := httptest.NewRecorder()
	router.ServeHTTP(disallowedRec, disallowedReq)
	if disallowedRec.Code != http.StatusBadRequest {
		t.Fatalf("disallowed type status = %d, want 400", disallowedRec.Code)
	}

	// List mixed items in Favoritos with pagination (limit=1)
	listItemsReq := httptest.NewRequest(http.MethodGet, "/v1/collections/"+fav.ID+"/items?limit=1", nil)
	listItemsReq.Header.Set("Authorization", "Bearer dev:user-1")
	listItemsRec := httptest.NewRecorder()
	router.ServeHTTP(listItemsRec, listItemsReq)
	if listItemsRec.Code != http.StatusOK {
		t.Fatalf("list items status = %d, want 200", listItemsRec.Code)
	}
	var page1 ListItemsResult
	_ = json.NewDecoder(listItemsRec.Body).Decode(&page1)
	if len(page1.Items) != 1 || page1.Items[0].ID != "movie-1" || page1.NextCursor == nil {
		t.Fatalf("unexpected page1 items: %+v", page1)
	}

	// Page 2 with cursor
	page2Req := httptest.NewRequest(http.MethodGet, "/v1/collections/"+fav.ID+"/items?limit=1&cursor="+*page1.NextCursor, nil)
	page2Req.Header.Set("Authorization", "Bearer dev:user-1")
	page2Rec := httptest.NewRecorder()
	router.ServeHTTP(page2Rec, page2Req)
	if page2Rec.Code != http.StatusOK {
		t.Fatalf("page2 status = %d, want 200", page2Rec.Code)
	}
	var page2 ListItemsResult
	_ = json.NewDecoder(page2Rec.Body).Decode(&page2)
	if len(page2.Items) != 1 || page2.Items[0].ID != "book-1" || page2.NextCursor != nil {
		t.Fatalf("unexpected page2 items: %+v", page2)
	}

	// Rename & archive Favoritos
	patchReq := httptest.NewRequest(
		http.MethodPatch,
		"/v1/collections/"+fav.ID,
		bytes.NewBufferString(`{"name":"Favoritos 2026","status":"archived"}`),
	)
	patchReq.Header.Set("Authorization", "Bearer dev:user-1")
	patchRec := httptest.NewRecorder()
	router.ServeHTTP(patchRec, patchReq)
	if patchRec.Code != http.StatusOK {
		t.Fatalf("patch status = %d, want 200 (%s)", patchRec.Code, patchRec.Body.String())
	}
	var patched Collection
	_ = json.NewDecoder(patchRec.Body).Decode(&patched)
	if patched.Name != "Favoritos 2026" || patched.Status != StatusArchived || patched.ItemCount != 2 {
		t.Fatalf("unexpected patched collection: %+v", patched)
	}

	// Adding item to archived collection fails with 409
	store.put("user-1", &fakeMemberItem{
		id:        "series-1",
		mediaType: catalog.MediaTypeSeries,
		title:     "The Chosen",
		status:    catalog.StatusInProgress,
		updatedAt: now.Add(2 * time.Second),
	})
	archivedAddReq := httptest.NewRequest(http.MethodPut, "/v1/collections/"+fav.ID+"/items/series-1", nil)
	archivedAddReq.Header.Set("Authorization", "Bearer dev:user-1")
	archivedAddRec := httptest.NewRecorder()
	router.ServeHTTP(archivedAddRec, archivedAddReq)
	if archivedAddRec.Code != http.StatusConflict {
		t.Fatalf("add to archived status = %d, want 409", archivedAddRec.Code)
	}

	// Filter collections by status=archived
	listArchReq := httptest.NewRequest(http.MethodGet, "/v1/collections?status=archived", nil)
	listArchReq.Header.Set("Authorization", "Bearer dev:user-1")
	listArchRec := httptest.NewRecorder()
	router.ServeHTTP(listArchRec, listArchReq)
	if listArchRec.Code != http.StatusOK {
		t.Fatalf("list archived status = %d, want 200", listArchRec.Code)
	}
	var archResp listCollectionsResponse
	_ = json.NewDecoder(listArchRec.Body).Decode(&archResp)
	if len(archResp.Items) != 1 || archResp.Items[0].ID != fav.ID {
		t.Fatalf("unexpected archived list: %+v", archResp)
	}

	// Cross-user get/patch/delete must fail with 404
	for _, tc := range []struct {
		method string
		path   string
		body   string
	}{
		{http.MethodGet, "/v1/collections/" + fav.ID, ""},
		{http.MethodPatch, "/v1/collections/" + fav.ID, `{"name":"Hack"}`},
		{http.MethodDelete, "/v1/collections/" + fav.ID, ""},
	} {
		req := httptest.NewRequest(tc.method, tc.path, bytes.NewBufferString(tc.body))
		req.Header.Set("Authorization", "Bearer dev:user-2")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if rec.Code != http.StatusNotFound {
			t.Fatalf("cross-user %s %s status = %d, want 404", tc.method, tc.path, rec.Code)
		}
	}

	// Remove movie-1 from Favoritos preserves movie-1 and decrements itemCount
	remReq := httptest.NewRequest(http.MethodDelete, "/v1/collections/"+fav.ID+"/items/movie-1", nil)
	remReq.Header.Set("Authorization", "Bearer dev:user-1")
	remRec := httptest.NewRecorder()
	router.ServeHTTP(remRec, remReq)
	if remRec.Code != http.StatusOK {
		t.Fatalf("remove item status = %d, want 200", remRec.Code)
	}
	var remRes MembershipResult
	_ = json.NewDecoder(remRec.Body).Decode(&remRes)
	if remRes.Collection.ItemCount != 1 || len(remRes.CollectionIDs) != 0 {
		t.Fatalf("unexpected remove result: %+v", remRes)
	}
	if _, stillExists := store.items["user-1"]["movie-1"]; !stillExists {
		t.Fatal("movie-1 should be preserved after removal from collection")
	}

	// Delete Favoritos preserves book-1 and strips fav.ID while preserving booksOnly.ID
	delReq := httptest.NewRequest(http.MethodDelete, "/v1/collections/"+fav.ID, nil)
	delReq.Header.Set("Authorization", "Bearer dev:user-1")
	delRec := httptest.NewRecorder()
	router.ServeHTTP(delRec, delReq)
	if delRec.Code != http.StatusNoContent {
		t.Fatalf("delete status = %d, want 204", delRec.Code)
	}
	if !slices.Equal(book.collectionIDs, []string{booksOnly.ID}) {
		t.Fatalf("book collectionIds after deleting fav = %v, want [%s]", book.collectionIDs, booksOnly.ID)
	}
}

func TestCollectionsHandlersValidationAndBodyLimits(t *testing.T) {
	repo := NewMemoryRepository()
	handler := NewHandler(repo)

	mux := http.NewServeMux()
	mux.HandleFunc("POST /v1/collections", handler.Create)
	mux.HandleFunc("PATCH /v1/collections/{collectionId}", handler.Update)

	router := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(
		httpapi.MaxBodyBytes(1024)(mux),
	)

	col, err := repo.Create(context.Background(), "user-1", CreateInput{Name: "Estudos"})
	if err != nil {
		t.Fatalf("seed collection: %v", err)
	}

	// Null on non-nullable name and empty patch must return 400
	for _, body := range []string{`{}`, `{"name":null}`, `{"status":"deleted"}`, `{"unknown":1}`} {
		req := httptest.NewRequest(http.MethodPatch, "/v1/collections/"+col.ID, bytes.NewBufferString(body))
		req.Header.Set("Authorization", "Bearer dev:user-1")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("patch %s status = %d, want 400", body, rec.Code)
		}
	}

	tooLongDesc := httptest.NewRequest(
		http.MethodPost,
		"/v1/collections",
		bytes.NewBufferString(`{"name":"Teologia","description":"`+strings.Repeat("a", 301)+`"}`),
	)
	tooLongDesc.Header.Set("Authorization", "Bearer dev:user-1")
	recDesc := httptest.NewRecorder()
	router.ServeHTTP(recDesc, tooLongDesc)
	if recDesc.Code != http.StatusBadRequest {
		t.Fatalf("description > 300 status = %d, want 400", recDesc.Code)
	}

	oversized := httptest.NewRequest(
		http.MethodPost,
		"/v1/collections",
		bytes.NewBufferString(`{"name":"Teologia","description":"`+strings.Repeat("b", 1200)+`"}`),
	)
	oversized.Header.Set("Authorization", "Bearer dev:user-1")
	recLarge := httptest.NewRecorder()
	router.ServeHTTP(recLarge, oversized)
	if recLarge.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized status = %d, want 413", recLarge.Code)
	}
}
