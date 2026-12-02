<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/drive/1QUuIqf_pSAfzav6JD96nY6qr98C2mgKu

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Cross-device bill review

Monthly receipt review groups expenses with the same calendar month, category and tag set. Friend payments are excluded. Classification can reuse consistent merchant and product matches from the existing ledger; conflicting history stays out of automatic grouping. A confirmed receipt creates one ledger entry dated on its last purchase, with the individual purchases in its note. Rerun the setup SQL before deployment to add source IDs and prevent overlapping imported purchases from being counted twice.

1. Run [the bill review setup SQL](supabase/bill-review-setup.sql) in the project's Supabase SQL Editor. Keep row-level security enabled.
2. Create or invite the reviewers in Supabase Auth. For each account, set the administrator-managed `auth.users.raw_app_meta_data.bill_member_id` to the existing `public.members.id` as a string. Do this in the SQL Editor as an administrator, never through client-editable user metadata. Sign in again after changing the binding.
3. Deploy the app with the existing Supabase URL and browser key. In Import Bills, select the existing ledger member and sign into Cloud Sync with that member's email and password on both devices.
4. On the browser that holds older pending batches, use Sync Local Pending Bills. The other device can open Import Bills and refresh to see their filenames and resume.

Original files and ZIP passwords stay on the device. The database stores parsed review progress and restricts it to its authenticated owner.

Existing deployments must rerun the setup SQL before deploying the atomic review update. The new RPC saves the ledger and review decision together, and rejects actions from a stale batch revision. To verify after deployment, open the same synthetic batch on two devices: save one item on the first device, then try to save that same item from the old view on the second. Check that the ledger contains exactly one entry and that reopening the batch resumes at the next item.
