# Deploying to Google Cloud Run

URL: https://linebreak-kl-579619937477.asia-southeast1.run.app

It runs in the Google Cloud project `linebreak-kl` in Singapore (`asia-southeast1`).

One Docker service serves both the page and the AI endpoint (`server/main.ts`). There is no database.

## The first time

You need a Google Cloud project with billing turned on. In a new project the build account must first be allowed to read the uploaded source (once only, already done):

```
gcloud projects add-iam-policy-binding linebreak-kl --member=serviceAccount:579619937477-compute@developer.gserviceaccount.com --role=roles/run.builder
```

Then deploy:

```
gcloud run deploy linebreak-kl --source . --project linebreak-kl --region asia-southeast1 --allow-unauthenticated --max-instances 1 --memory 512Mi
```

The same line updates the site. Pushing to GitHub does not update it.

- `--max-instances 1`: the count of AI calls is kept in memory, so it is only right with a single instance. It also prevents surprise costs.
- It shuts down when nobody is watching, and the next visitor waits a few seconds. Open it once before the talk.

## AI (optional)

On the service page in Cloud Run, open **Edit & deploy new revision** → **Variables & Secrets** and add `ILMU_API_KEY`. Enter the key only there. Never put it in the code or in a chat. A separate key for the site is best, so it can be turned off without affecting your own computer.

- Without a key the page says that AI is not available, and the same form can be filled in by hand.
- The URL is public and anyone can press the button. There is no limit per person, only 1,000 calls in 24 hours for everyone together (`server/limit.ts`), so a script cannot use up the whole quota. A spoken sentence may have at most 600 characters.
- The count is in memory and starts over when the service restarts, which also happens after a while without visitors. So it is not strict. Set a spending limit for the key in the ILMU console as well.

## Check after deploying

- `/api/health` returns `{"ok":true}`
- The four replays and your own cut all open, and "Watch demo" plays and can jump to every chapter
- `/api/ai` shows whether the AI is on
