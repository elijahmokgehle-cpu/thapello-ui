# Firestore rules emulator tests

These tests use the Firebase Emulator Suite and a demo project ID. They do not
connect to or modify a Firebase production project.

Prerequisites: Java, `firebase-tools`, `@firebase/rules-unit-testing` 5.x, and
the repository's existing `firebase` client SDK. Install the two test tools as
development dependencies when registry access is available:

```powershell
npm install --save-dev @firebase/rules-unit-testing@^5.0.2 firebase-tools@^15.37.0
```

Run from the repository root:

```powershell
firebase emulators:exec --project demo-thapello-firestore-rules --only firestore "node --test security-tests/firestoreRules.emulator.mjs"
```

The Firebase CLI reads `firestore.rules` and `firestore.indexes.json` through
`firebase.json`. No live Firebase project alias is configured here.
