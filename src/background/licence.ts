// Membership: $12 a year or $1.49 a month for the human-reviewed policy list and policy change alerts.
// Everything that runs on the device (typing and upload checks, script blocking, automatic policy
// reading, private words, site rules) is free for everyone.
//
// Payments go through a payment service. Wire it up here and only here: ExtensionPay
// (npm i extpay; ExtPay(id).getUser() gives { paid }) or a Stripe/Paddle checkout with a licence key.
// Until then, membership is the test switch in Settings → Membership.
// The check sends nothing but this install's licence id: never anything typed, never a site visited.
import { getSettings } from "../shared/storage";

export interface Membership {
  active: boolean;
  /** Sent with the reviewed-list download so the list server can check membership. */
  token?: string;
}

export async function membership(): Promise<Membership> {
  const s = await getSettings();
  return { active: s.member };
}
