# Deploying CDEMS on AWS

Everything is done from **AWS CloudShell**, so nothing has to be installed on your laptop.

## 1. Upload and run

1. Open CloudShell in the console (check the region in the top bar).
2. Actions -> Upload file -> choose the project zip.
3. Run (put in your region and your public IP from https://checkip.amazonaws.com):

```bash
mkdir ~/cdems && unzip -q ~/cdems.zip -d ~/cdems && cd ~/cdems
AWS_REGION=ap-southeast-2 bash infra/cloudshell-deploy.sh <your-ip>
```

4. Wait 2-3 minutes after it finishes, then open `http://<public-ip>:3000`.
5. Authority login: `cat ~/cdems-credentials.txt`

## 2. What the script does

1. `infra/aws-setup.sh` creates the S3 bucket (public access blocked), the SQS queue, two DynamoDB tables, the SNS topic, and the IAM role + instance profile for EC2.
2. Generates a JWT secret and the authority password, and writes the `.env` file.
3. Uploads the app and `.env` to the S3 bucket.
4. Creates a security group that only allows port 3000 from your IP.
5. Launches an Amazon Linux 2023 `t3.micro` instance with the IAM role and a user-data script.
6. On first boot the user-data script installs Node.js, downloads the app from S3, runs `npm ci` and starts it as a systemd service.

Running the script again redeploys: it reuses the same resources, uploads the new code, replaces the old instance and prints the new IP.

## 3. Check it works

- `http://<ip>:3000/api/health` shows `"cloudMode":"aws"`.
- Submit a report with a photo, then look in S3 under `incidents/`.
- DynamoDB -> `cdems_incidents` shows the record with its history.
- Track the code: status goes from `QUEUED` to `VERIFIED` once the worker has run.

## 4. Save credits / clean up

- Stop: `aws ec2 stop-instances --instance-ids <id>` (the public IP changes when you start it again).
- New IP not allowed: `aws ec2 authorize-security-group-ingress --group-id <sg> --protocol tcp --port 3000 --cidr <new-ip>/32`
- After the course: terminate the instance, empty and delete the bucket, and delete the tables, queue, topic, security group and IAM role.
