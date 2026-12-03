# CDEMS - Cloud-Based Disaster and Emergency Management System

UCS531 Cloud Computing project by **Utpal Kabiraj, Jiya and Jayesh Kanti Poddar**.

Citizens report emergencies (with photos) and get a tracking code. A background worker gives each report a priority and sends an alert. Authorities see all reports and update their status.

> Academic project. It is not connected to real emergency services. In real danger call 112.

![Architecture](docs/architecture.png)

## AWS services used

| Service | What it does here |
| --- | --- |
| EC2 | Runs the Node.js server (API + website + worker) |
| S3 | Stores photos and PDFs attached to reports |
| DynamoDB | Stores incidents and user accounts |
| SQS | Queue between the API and the background worker |
| SNS | Sends alerts for new reports |
| IAM | Role that lets the EC2 server use the services above (no access keys in code) |

## How a report flows

1. Browser sends the report to `POST /api/incidents`.
2. The server saves the files to **S3**, saves the record to **DynamoDB** with status `QUEUED`, and puts a message on **SQS**.
3. The browser immediately gets a tracking code.
4. The worker reads the message from SQS, decides a priority, sets the status to `VERIFIED` and publishes an **SNS** alert.
5. An authority logs in, opens the report and moves it to `IN_PROGRESS`, then `RESOLVED` (or `REJECTED`).

## Project structure

```
public/            website (index.html, styles.css, app.js)
src/server.js      starts everything
src/app.js         Express app and routes
src/config/        settings from .env
src/middleware/    login checks (JWT) and roles
src/routes/        REST API: auth, incidents, health
src/services/      incident logic and the SQS worker
src/providers/     S3, DynamoDB, SQS, SNS (each has a local version too)
src/utils/seed.js  creates the first accounts
infra/             AWS setup and deployment scripts
tests/             API test
```

Each provider checks `CLOUD_MODE`. In `local` mode it uses files and memory instead of AWS, so the same code runs on a laptop with no AWS account.

## Run locally

Needs Node.js 22 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:3000. Demo accounts (local mode only, password `Demo@123`):

- Authority: `authority@cdems.gov`
- Citizen: `citizen@cdems.gov`

Run the test with `npm test`.

## Deploy to AWS

See [docs/AWS_DEPLOYMENT.md](docs/AWS_DEPLOYMENT.md). Short version, from AWS CloudShell:

```bash
AWS_REGION=ap-southeast-2 bash infra/cloudshell-deploy.sh <your-public-ip>
```

## Screenshots

Running on AWS (EC2 in ap-southeast-2):

| Home page | Report received |
| --- | --- |
| ![Home](docs/screenshots/aws_home.png) | ![Received](docs/screenshots/aws_report_received.png) |

| Tracking (priority set by the SQS worker) | Authority dashboard |
| --- | --- |
| ![Track](docs/screenshots/aws_track.png) | ![Dashboard](docs/screenshots/authority_dashboard.png) |

AWS resources:

| EC2 | DynamoDB |
| --- | --- |
| ![EC2](docs/screenshots/console_ec2.png) | ![DynamoDB](docs/screenshots/console_dynamodb.png) |

| S3 | SQS |
| --- | --- |
| ![S3](docs/screenshots/console_s3.png) | ![SQS](docs/screenshots/console_sqs.png) |

## API endpoints

| Method | Path | Who |
| --- | --- | --- |
| POST | `/api/auth/register` | anyone (creates a citizen) |
| POST | `/api/auth/login` | anyone |
| POST | `/api/incidents` | anyone (guest or citizen) |
| GET | `/api/incidents/track/:code` | anyone |
| GET | `/api/incidents/mine` | citizen |
| GET | `/api/incidents` | authority |
| GET | `/api/incidents/:id` | authority |
| PATCH | `/api/incidents/:id/status` | authority |
| GET | `/api/incidents/:id/files/:index` | authority |
| GET | `/api/health` | anyone |

## Roles

| Role | Can do |
| --- | --- |
| Guest | Submit a report, track it with the code |
| Citizen | Same, plus see their own reports |
| Authority | See all reports, view attachments, change status |

## Team

| Member | Roll number |
| --- | --- |
| Utpal Kabiraj | 1024170034 |
| Jiya | 1024170039 |
| Jayesh Kanti Poddar | 1024170245 |

## Known limitations

- One EC2 instance in one Availability Zone, so there is no load balancer or auto scaling.
- Runs on HTTP, not HTTPS.
- The worker runs inside the web server process.
- DynamoDB is read with Scan, which is fine for a demo but slow for large data.
