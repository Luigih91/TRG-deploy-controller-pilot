-- Local trusted host only, independent of the replaceable replay store.
CREATE TABLE policy_state (
 id INTEGER PRIMARY KEY CHECK(id=1),
 guard_id TEXT CHECK(guard_id IS NULL OR (length(guard_id)=32 AND guard_id NOT GLOB '*[^0-9a-f]*')),
 mode TEXT NOT NULL CHECK(mode IN ('unbound','pending','paused','active','recovering','revoked')),
 epoch TEXT NOT NULL CHECK(length(epoch)=32 AND epoch NOT GLOB '*[^0-9a-f]*'),
 last_clock INTEGER NOT NULL CHECK(last_clock>=0),
 signer TEXT CHECK(signer IS NULL OR (length(signer)=64 AND signer NOT GLOB '*[^0-9a-f]*')),
 public_key BLOB CHECK(public_key IS NULL OR length(public_key)=44),
 challenge TEXT CHECK(challenge IS NULL OR (length(challenge)=32 AND challenge NOT GLOB '*[^0-9a-f]*')),
 expected_fingerprint TEXT CHECK(expected_fingerprint IS NULL OR (length(expected_fingerprint)=64 AND expected_fingerprint NOT GLOB '*[^0-9a-f]*')),
 challenge_issued INTEGER,
 challenge_expires INTEGER,
 CHECK(
 (mode='unbound' AND signer IS NULL AND public_key IS NULL AND challenge IS NULL AND expected_fingerprint IS NULL AND challenge_issued IS NULL AND challenge_expires IS NULL)
 OR (mode='pending' AND signer IS NULL AND public_key IS NULL AND challenge IS NOT NULL AND expected_fingerprint IS NOT NULL AND challenge_issued IS NOT NULL AND challenge_expires IS NOT NULL AND challenge_issued>=0 AND challenge_expires>challenge_issued AND challenge_expires-challenge_issued<=120)
 OR (mode IN ('paused','active','recovering','revoked') AND signer IS NOT NULL AND public_key IS NOT NULL AND challenge IS NULL AND expected_fingerprint IS NULL AND challenge_issued IS NULL AND challenge_expires IS NULL)
 )
) STRICT;
CREATE TABLE policy_intents (
 signer TEXT NOT NULL CHECK(length(signer)=64 AND signer NOT GLOB '*[^0-9a-f]*'),
 nonce TEXT NOT NULL CHECK(length(nonce)=32 AND nonce NOT GLOB '*[^0-9a-f]*'),
 digest TEXT NOT NULL CHECK(length(digest)=64 AND digest NOT GLOB '*[^0-9a-f]*'),
 epoch TEXT NOT NULL CHECK(length(epoch)=32 AND epoch NOT GLOB '*[^0-9a-f]*'),
 expires INTEGER NOT NULL CHECK(expires>0),
 PRIMARY KEY(signer,nonce)
) STRICT;
CREATE TABLE policy_events (
 seq INTEGER PRIMARY KEY,
 action TEXT NOT NULL CHECK(action IN ('initialize','enrollment-challenge','enroll','resume','stop','begin-recovery','complete-recovery','revoke','intent','accepted')),
 epoch TEXT NOT NULL CHECK(length(epoch)=32 AND epoch NOT GLOB '*[^0-9a-f]*'),
 at INTEGER NOT NULL CHECK(at>=0),
 signer TEXT CHECK(signer IS NULL OR (length(signer)=64 AND signer NOT GLOB '*[^0-9a-f]*')),
 nonce TEXT CHECK(nonce IS NULL OR (length(nonce)=32 AND nonce NOT GLOB '*[^0-9a-f]*'))
) STRICT;
-- Guard against inadvertent mutations through this prototype. Not tamper-proof
-- against an administrator who can replace the database or alter its schema.
CREATE TRIGGER policy_no_delete BEFORE DELETE ON policy_state BEGIN SELECT RAISE(ABORT,'policy deletion denied'); END;
CREATE TRIGGER policy_terminal BEFORE UPDATE ON policy_state WHEN OLD.mode='revoked' BEGIN SELECT RAISE(ABORT,'terminal revocation'); END;
CREATE TRIGGER policy_clock_monotonic BEFORE UPDATE ON policy_state WHEN NEW.last_clock<OLD.last_clock BEGIN SELECT RAISE(ABORT,'clock rollback'); END;
CREATE TRIGGER intents_no_delete BEFORE DELETE ON policy_intents BEGIN SELECT RAISE(ABORT,'intent deletion denied'); END;
CREATE TRIGGER intents_no_update BEFORE UPDATE ON policy_intents BEGIN SELECT RAISE(ABORT,'intent update denied'); END;
CREATE TRIGGER events_no_delete BEFORE DELETE ON policy_events BEGIN SELECT RAISE(ABORT,'event deletion denied'); END;
CREATE TRIGGER events_no_update BEFORE UPDATE ON policy_events BEGIN SELECT RAISE(ABORT,'event update denied'); END;
CREATE TRIGGER policy_guard_immutable BEFORE UPDATE ON policy_state WHEN NEW.guard_id IS NOT OLD.guard_id BEGIN SELECT RAISE(ABORT,'guard identity immutable'); END;
-- V3 Astro artifact evidence: tied to the same durable intent and witness.
CREATE TABLE policy_artifact_intents (
 signer TEXT NOT NULL,
 nonce TEXT NOT NULL,
 project TEXT NOT NULL CHECK(project IN ('trg-pilot','cld-pilot')),
 artifact_digest TEXT NOT NULL CHECK(length(artifact_digest)=64 AND artifact_digest NOT GLOB '*[^0-9a-f]*'),
 compiler_digest TEXT NOT NULL CHECK(length(compiler_digest)=64 AND compiler_digest NOT GLOB '*[^0-9a-f]*'),
 approval_manifest_digest TEXT NOT NULL CHECK(length(approval_manifest_digest)=64 AND approval_manifest_digest NOT GLOB '*[^0-9a-f]*'),
 release_signature BLOB NOT NULL CHECK(length(release_signature)=64),
 PRIMARY KEY(signer,nonce),
 FOREIGN KEY(signer,nonce) REFERENCES policy_intents(signer,nonce)
) STRICT;
CREATE TRIGGER artifacts_no_delete BEFORE DELETE ON policy_artifact_intents BEGIN SELECT RAISE(ABORT,'artifact deletion denied'); END;
CREATE TRIGGER artifacts_no_update BEFORE UPDATE ON policy_artifact_intents BEGIN SELECT RAISE(ABORT,'artifact update denied'); END;
