CREATE TABLE approval_reservations (
 signer TEXT NOT NULL CHECK(length(signer)=64 AND signer NOT GLOB '*[^0-9a-f]*'),
 nonce TEXT NOT NULL CHECK(length(nonce)=32 AND nonce NOT GLOB '*[^0-9a-f]*'),
 digest TEXT NOT NULL CHECK(length(digest)=64 AND digest NOT GLOB '*[^0-9a-f]*'),
 expires INTEGER NOT NULL CHECK(typeof(expires)='integer' AND expires>0),
 PRIMARY KEY(signer,nonce)
) STRICT;
