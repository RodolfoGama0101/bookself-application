import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  acceptFamilyInviteSchema,
  buildFamilyInvitePath,
  buildFamilyInviteUrl,
  countEnabledVisibilityScopes,
  createFamilyInviteSchema,
  DEFAULT_FAMILY_VISIBILITY,
  extractFamilyInviteCode,
  FAMILY_RELATIONSHIPS,
  formatFamilyInviteShareText,
  formatRelationshipLabel,
  formatVisibilitySummary,
  getReciprocalRelationship,
  updateFamilyMemberSchema,
} from './family.ts';

describe('family shared helpers', () => {
  it('computes reciprocal relationships accurately', () => {
    assert.equal(getReciprocalRelationship('parent'), 'child');
    assert.equal(getReciprocalRelationship('child'), 'parent');
    assert.equal(getReciprocalRelationship('grandparent'), 'grandchild');
    assert.equal(getReciprocalRelationship('grandchild'), 'grandparent');
    assert.equal(getReciprocalRelationship('spouse'), 'spouse');
    assert.equal(getReciprocalRelationship('sibling'), 'sibling');
    assert.equal(getReciprocalRelationship('relative'), 'relative');
    assert.equal(getReciprocalRelationship('friend'), 'friend');
    assert.equal(getReciprocalRelationship('other'), 'other');
    assert.equal(FAMILY_RELATIONSHIPS.length, 9);
  });

  it('formats relationship labels with custom label precedence', () => {
    assert.equal(formatRelationshipLabel('spouse'), 'Cônjuge');
    assert.equal(formatRelationshipLabel('relative', '  Tio Marcos  '), 'Tio Marcos');
    assert.equal(formatRelationshipLabel('friend', '   '), 'Amigo(a)');
    assert.equal(formatRelationshipLabel('parent', null), 'Pai / Mãe');
  });

  it('counts and summarizes visibility scopes', () => {
    assert.equal(countEnabledVisibilityScopes(DEFAULT_FAMILY_VISIBILITY), 5);
    assert.equal(formatVisibilitySummary(DEFAULT_FAMILY_VISIBILITY), 'Tudo compartilhado');

    const none = {
      shareBible: false,
      shareBooks: false,
      shareMovies: false,
      shareSeries: false,
      shareReadingActivity: false,
    };
    assert.equal(countEnabledVisibilityScopes(none), 0);
    assert.equal(formatVisibilitySummary(none), 'Nada compartilhado');

    const partial = { ...none, shareBible: true, shareBooks: true };
    assert.equal(countEnabledVisibilityScopes(partial), 2);
    assert.equal(formatVisibilitySummary(partial), 'Bíblia, Livros');
  });

  it('builds and extracts invite codes from raw codes and URLs', () => {
    assert.equal(buildFamilyInvitePath('AbC_123-xyZ'), '/family?invite=AbC_123-xyZ');
    assert.equal(
      buildFamilyInviteUrl('https://bookself.app/', 'AbC_123-xyZ'),
      'https://bookself.app/family?invite=AbC_123-xyZ',
    );
    assert.equal(extractFamilyInviteCode('AbC_123-xyZ'), 'AbC_123-xyZ');
    assert.equal(
      extractFamilyInviteCode('https://bookself.app/family?invite=AbC_123-xyZ&ref=wa'),
      'AbC_123-xyZ',
    );
    assert.equal(extractFamilyInviteCode('/family?invite=Code_99'), 'Code_99');
    assert.equal(extractFamilyInviteCode('  Code 12!  '), 'Code12');
    assert.equal(extractFamilyInviteCode('   '), '');
  });

  it('formats share text with and without url', () => {
    const withUrl = formatFamilyInviteShareText({
      code: 'ABC123',
      relationship: 'spouse',
      url: 'https://bookself.app/family?invite=ABC123',
    });
    assert.match(withUrl, /Cônjuge/);
    assert.match(withUrl, /https:\/\/bookself\.app\/family\?invite=ABC123/);

    const codeOnly = formatFamilyInviteShareText({
      code: 'ABC123',
      relationship: 'sibling',
      relationshipLabel: 'Irmã',
    });
    assert.match(codeOnly, /Irmã/);
    assert.match(codeOnly, /ABC123/);
  });

  it('validates create, accept, and update schemas', () => {
    const validCreate = createFamilyInviteSchema.safeParse({
      relationship: 'child',
      relationshipLabel: 'Filho mais velho',
      visibility: DEFAULT_FAMILY_VISIBILITY,
      note: 'Vamos acompanhar a Bíblia juntos!',
    });
    assert.equal(validCreate.success, true);

    const invalidCreate = createFamilyInviteSchema.safeParse({
      relationship: 'child',
      relationshipLabel: 'a'.repeat(41),
      visibility: DEFAULT_FAMILY_VISIBILITY,
    });
    assert.equal(invalidCreate.success, false);

    const validAccept = acceptFamilyInviteSchema.safeParse({
      relationship: 'parent',
      visibility: { ...DEFAULT_FAMILY_VISIBILITY, shareMovies: false },
    });
    assert.equal(validAccept.success, true);

    assert.equal(updateFamilyMemberSchema.safeParse({}).success, false);
    assert.equal(updateFamilyMemberSchema.safeParse({ relationshipLabel: null }).success, true);
    assert.equal(
      updateFamilyMemberSchema.safeParse({ visibility: DEFAULT_FAMILY_VISIBILITY }).success,
      true,
    );
  });
});
