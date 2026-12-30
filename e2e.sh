for t in reopen e2e; do timeout 170 npx firebase emulators:exec --project demo-billbook "node test/$t.mjs" 2>&1 | grep -vE "^i |^⚠|hub|logging|^✔" | tail -150; done
