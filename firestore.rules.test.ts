import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

test('Firestore rules enforce global default-deny catch-all and rules_version 2', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');
  assert.match(rules, /rules_version\s*=\s*'2'/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('Dirty Dozen #1-#3: Shadow fields, identity spoofing, and unverified email writes are blocked', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');
  assert.match(rules, /hasOnly\(/);
  assert.match(rules, /incoming\(\)\.isVerified == false/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /data\.authorId == request\.auth\.uid/);
});

test('Dirty Dozen #4: Private PII collection restricts get to owner and denies list', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');
  const userPrivateBlock = rules.slice(rules.indexOf('match /userPrivate/{userId}'));
  assert.match(userPrivateBlock, /allow get:/);
  assert.doesNotMatch(userPrivateBlock.slice(0, userPrivateBlock.indexOf('match /categories')), /allow list:/);
});

test('Dirty Dozen #5-#7: Timestamp forgery, view count jumps, and self-verification are blocked', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
  assert.match(rules, /incoming\(\)\.views == existing\(\)\.views \+ 1/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(\['views'\]\)/);
});

test('Dirty Dozen #8-#12: Path ID poisoning, oversized payloads, orphaned chapters, and unauthorized list queries are blocked', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');
  assert.match(rules, /isValidId\(storyId\)/);
  assert.match(rules, /isValidId\(chapterId\)/);
  assert.match(rules, /data\.content\.size\(\) <= 25000/);
  assert.match(rules, /existsAfter\(\/databases\/\$\(database\)\/documents\/stories\/\$\(storyId\)\)/);
  assert.match(rules, /allow list: if existing\(\)\.status == 'published'/);
});

test('Admin RBAC, custom categories, and image URL scheme validation are enforced', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
    firestore: Record<string, unknown>;
  };
  assert.match(rules, /request\.auth\.token\.email == 'merlinfiverr0@gmail\.com'/);
  assert.match(rules, /function isSafeImageUrl/);
  assert.ok(blueprint.firestore['/categories/{categoryId}']);
  assert.ok(blueprint.firestore['/siteSettings/{settingId}']);
  assert.ok(blueprint.firestore['/stories/{storyId}/chapters/{chapterId}']);
  assert.ok(blueprint.firestore['/stories/{storyId}/comments/{commentId}']);
});
