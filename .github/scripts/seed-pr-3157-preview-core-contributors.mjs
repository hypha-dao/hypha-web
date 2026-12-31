// Preview-only QA seed for hypha-dao/hypha-web#3157. Never production.
// Inserts two labelled Core Contributor rows on the PR Neon branch so the
// overview widget can be verified populated. Idempotent on document slug.
//
// Requires BRANCH_DB_URL from create-branch-action (the preview branch) and
// GITHUB_PR_NUMBER=3157. Refuses when the URL matches DEFAULT_DB_URL (parent).
import { createRequire } from 'node:module';
import path from 'node:path';

const PACKAGE = 'packages/storage-postgres';
const PR = '3157';
const SPACE_SLUG = 'hypha-energy';
const LABEL = 'Core Contributor';
const SEEDS = [
  {
    personSlug: 'vladhram',
    documentSlug: 'qa-pr-3157-core-contributor-vladhram',
    documentTitle: 'QA PR 3157 — Core Contributor role (Vlad Hramtsov)',
    roleTitle: 'QA PR 3157 — Test role (Vlad Hramtsov)',
    timeCommitmentPercent: 80,
  },
  {
    personSlug: 'cometogether',
    documentSlug: 'qa-pr-3157-core-contributor-cometogether',
    documentTitle: 'QA PR 3157 — Core Contributor role (Alex Prate)',
    roleTitle: 'QA PR 3157 — Test role (Alex Prate)',
    timeCommitmentPercent: 50,
  },
];

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

async function main() {
  const pr = String(process.env.GITHUB_PR_NUMBER ?? '');
  if (pr !== PR) {
    throw new Error(
      `refusing: GITHUB_PR_NUMBER must be ${PR}, got ${pr || '(empty)'}`,
    );
  }
  const branchUrl = process.env.BRANCH_DB_URL ?? '';
  if (!branchUrl) {
    throw new Error('refusing: BRANCH_DB_URL is required');
  }
  const parentUrl = process.env.DEFAULT_DB_URL ?? '';
  if (parentUrl && branchUrl === parentUrl) {
    throw new Error(
      'refusing: BRANCH_DB_URL matches DEFAULT_DB_URL (parent/prod)',
    );
  }
  const branchHost = hostOf(branchUrl);
  const parentHost = hostOf(parentUrl);
  if (branchHost && parentHost && branchHost === parentHost) {
    throw new Error(
      'refusing: BRANCH_DB_URL host matches DEFAULT_DB_URL (parent/prod)',
    );
  }

  const require = createRequire(path.resolve(PACKAGE, 'package.json'));
  const { Client } = require('pg');
  const client = new Client({
    connectionString: branchUrl,
    connectionTimeoutMillis: 15_000,
    query_timeout: 30_000,
  });
  await client.connect();
  try {
    const space = await client.query(
      `SELECT id, slug FROM spaces WHERE slug = $1 LIMIT 1`,
      [SPACE_SLUG],
    );
    if (space.rowCount !== 1) {
      throw new Error(`space ${SPACE_SLUG} not found on preview branch`);
    }
    const spaceId = space.rows[0].id;
    const report = { space: { id: spaceId, slug: SPACE_SLUG }, rows: [] };

    await client.query('BEGIN');
    try {
      for (const seed of SEEDS) {
        const person = await client.query(
          `SELECT p.id, p.slug, p.name, p.surname
           FROM people p
           INNER JOIN memberships m ON m.person_id = p.id
           WHERE p.slug = $1 AND m.space_id = $2
           LIMIT 1`,
          [seed.personSlug, spaceId],
        );
        if (person.rowCount !== 1) {
          throw new Error(
            `member ${seed.personSlug} not found in ${SPACE_SLUG}`,
          );
        }
        const personRow = person.rows[0];
        const existing = await client.query(
          `SELECT d.id AS document_id, d.slug AS document_slug,
                  c.id AS contributor_id, c.role_title, c.time_commitment_percent,
                  c.status, c.person_id
           FROM documents d
           LEFT JOIN space_core_contributors c ON c.document_id = d.id
           WHERE d.space_id = $1 AND d.slug = $2
           LIMIT 1`,
          [spaceId, seed.documentSlug],
        );

        if (
          existing.rowCount === 1 &&
          existing.rows[0].contributor_id != null
        ) {
          const row = existing.rows[0];
          report.rows.push({
            inserted: false,
            personId: row.person_id,
            personSlug: personRow.slug,
            personName: `${personRow.name ?? ''} ${
              personRow.surname ?? ''
            }`.trim(),
            documentId: row.document_id,
            documentSlug: row.document_slug,
            contributorId: row.contributor_id,
            roleTitle: row.role_title,
            timeCommitmentPercent: row.time_commitment_percent,
            status: row.status,
          });
          continue;
        }

        let documentId = existing.rows[0]?.document_id;
        if (documentId == null) {
          const insertedDoc = await client.query(
            `INSERT INTO documents (
               creator_id, space_id, title, description, state, slug, label
             ) VALUES ($1, $2, $3, $4, 'agreement', $5, $6)
             RETURNING id, slug`,
            [
              personRow.id,
              spaceId,
              seed.documentTitle,
              'Preview-only QA row for PR 3157. Not a real role.',
              seed.documentSlug,
              LABEL,
            ],
          );
          documentId = insertedDoc.rows[0].id;
        }

        const inserted = await client.query(
          `INSERT INTO space_core_contributors (
             space_id, person_id, document_id, role_title,
             duration_value, duration_unit, time_commitment_percent,
             frequency, compensation_period, payouts, responsibilities,
             status, starts_at, ends_at, creator_person_id, origin_kind
           ) VALUES (
             $1, $2, $3, $4,
             6, 'months', $5,
             'monthly', 'month', '[]'::jsonb, $6::jsonb,
             'active', now(), now() + interval '6 months', $2, 'app'
           )
           RETURNING id, person_id, document_id, role_title,
                     time_commitment_percent, status`,
          [
            spaceId,
            personRow.id,
            documentId,
            seed.roleTitle,
            seed.timeCommitmentPercent,
            JSON.stringify([
              'QA seed for PR 3157 — not a real role. Preview Neon branch only.',
            ]),
          ],
        );
        const row = inserted.rows[0];
        report.rows.push({
          inserted: true,
          personId: row.person_id,
          personSlug: personRow.slug,
          personName: `${personRow.name ?? ''} ${
            personRow.surname ?? ''
          }`.trim(),
          documentId: row.document_id,
          documentSlug: seed.documentSlug,
          contributorId: row.id,
          roleTitle: row.role_title,
          timeCommitmentPercent: row.time_commitment_percent,
          status: row.status,
        });
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }

    console.log(JSON.stringify(report, null, 2));
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
