# Deployment

## Current status
The application is a mock/demo preview. Live credentials and external provider integrations are not enabled.

## Local
- `npm install`
- `npm run dev`
- Open `http://localhost:3000`
- Health: `GET /api/health`
- Overview: `GET /api/energy/overview?country=Sweden`

## Docker
- Build: `docker build -t nordic-baltic-energy .`
- Run: `docker run --rm -p 8080:8080 -e PORT=8080 nordic-baltic-energy`
- Smoke: `curl http://localhost:8080/api/health`

## Google Cloud Run
1. Enable Cloud Run and Artifact Registry.
2. Create an Artifact Registry repository.
3. Build: `docker build -t REGION-docker.pkg.dev/PROJECT_ID/nordic-baltic/nordic-baltic-energy:VERSION .`
4. Push: `docker push REGION-docker.pkg.dev/PROJECT_ID/nordic-baltic/nordic-baltic-energy:VERSION`
5. Deploy: `gcloud run deploy nordic-baltic-energy --image REGION-docker.pkg.dev/PROJECT_ID/nordic-baltic/nordic-baltic-energy:VERSION --region REGION --allow-unauthenticated --port 8080`
6. Configure live secrets only with Secret Manager environment bindings after provider verification.
7. Set health-check and readiness to `/api/health`; configure concurrency and minimum instances conservatively.

## Google AI Studio
A compatible Next.js server application can be imported or published only when the target supports App Router/server routes. Google AI Studio publishing must not copy `.env`, credentials or secret values into browser configuration. Verify the deployed route behavior and environment bindings before publishing.

## Secrets
Never use `NEXT_PUBLIC_*` for credentials. Use server environment variables and Secret Manager runtime bindings. Rotate keys if exposure is suspected.

## Rollback
Redeploy the previous immutable image digest:
`gcloud run services update-traffic nordic-baltic-energy --to-revisions=PREVIOUS=100 --region REGION`

## Database
The mock preview does not require a database. For TimescaleDB production, provision Cloud SQL/Timescale tooling, private networking and least-privilege credentials, then add migrations and retention policies before enabling live providers.
