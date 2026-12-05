# Security Specification — walkathawa (`walkathawa` Firestore Database)

## 1. Data Invariants
1. Default-deny catch-all at `/databases/{database}/documents/{document=**}` blocks every unmatched collection or operation.
2. PII (`email`) in `/userPrivate/{userId}` is strictly isolated from `/users/{userId}` and readable only via `get` by owner or verified bootstrapped admin (`merlinfiverr0@gmail.com`, `email_verified == true`), with `list` denied.
3. All chapters under `/stories/{storyId}/chapters/{chapterId}` must match the parent `storyId`, reference an existing or atomically created (`existsAfter`) parent story, and restrict management to the verified admin.
4. Comments under `/stories/{storyId}/comments/{commentId}` require verified authentication (`email_verified == true`), `authorId == request.auth.uid`, and a published parent story (`status == 'published'`).
5. View count increments by readers may affect only `['views']` and must strictly equal `existing().views + 1`.

## 2. Dirty Dozen Attack Payloads Blocked
1. Shadow field injection (`isAdmin: true`) on `/users/{uid}` or `/stories/{id}` (`hasOnly` check).
2. Self-verification spoofing (`isVerified: true`) during `/users/{uid}` creation.
3. Unverified email (`email_verified == false`) write or admin spoofing (`merlinfiverr0@gmail.com` without verification).
4. Cross-user PII `get` or `list` on `/userPrivate/{otherUid}`.
5. Client-forged timestamps (`createdAt != request.time` or mutating `createdAt` on update).
6. Arbitrary view count jump (`views: existing + 999`) or modifying story fields during view update.
7. Path ID poisoning (`> 128` chars or non-`[a-zA-Z0-9_-]` document IDs).
8. Oversized payload injection (`title > 140`, `excerpt > 320`, `content > 25000`, `body > 1000`).
9. Orphaned chapter write referencing a non-existent parent story (`!existsAfter`).
10. Unauthorized `list` scraping of draft stories (`status == 'draft'`) or private `userPrivate`.
11. Unsafe image URL schemes (`javascript:...`, `http://...`) on `coverImageURL` or `imageURL`.
12. Creating comments on unpublished draft stories or impersonating another `authorId`.
