timeout 170 npx firebase emulators:exec --project demo-billbook "node test/e2e.mjs" 2>&1 | grep -vE "^i |^⚠|hub|logging|^✔" | tail -150
