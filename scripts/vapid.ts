/* Generate a VAPID key pair for Web Push. Usage: npm run vapid */
import { generateVAPIDKeys } from "web-push";

const keys = generateVAPIDKeys();
console.log("Add these to .env.local (keep the private key secret):\n");
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
console.log("VAPID_SUBJECT=mailto:you@example.com");
