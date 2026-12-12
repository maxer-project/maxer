import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { APPLICATION_PLATFORM_CATALOG } from '#lib/application-platforms.js';
import { schema } from './schema.js';
import { configureDatabaseEncryption, encryptPlaintextDatabase, getDatabaseEncryptionKey, hasPlaintextSqliteHeader, withDatabaseBootstrapLock } from './database-crypto.js';
import { getDataDirectory } from './data-directory.js';
import { cleanupGuestProfileAfterRestart } from '../guest-profile.js';
export { getDataDirectory } from './data-directory.js';

export type MaxerDatabase = BetterSQLite3Database<typeof schema>;

let sqlite: Database.Database | undefined;
let orm: MaxerDatabase | undefined;

function assertDatabaseIntegrity(client: Database.Database, stage: string): void {
  const result = client.pragma('integrity_check', { simple: true });
  if (result !== 'ok') throw new Error('Maxer database integrity check failed ' + stage + '. Restore the latest verified backup before continuing.');
}

function getDatabaseFilePath(client: Database.Database): string | null {
  const databases = client.pragma('database_list') as Array<{ name: string; file: string }>;
  return databases.find((database) => database.name === 'main')?.file || null;
}

function openDatabaseFile(path: string, key: Buffer | null): Database.Database {
  const client = new Database(path);
  try {
    if (key) configureDatabaseEncryption(client, key);
    else client.prepare('SELECT name FROM sqlite_master LIMIT 1').get();
    return client;
  } catch (error) {
    client.close();
    throw new Error('The Maxer database could not be opened. Verify the encryption key and restore a matching verified backup.', { cause: error });
  }
}

function createPreMigrationBackup(client: Database.Database, key: Buffer | null): string | null {
  const path = getDatabaseFilePath(client);
  if (!path) return null;
  const directory = join(dirname(path), 'migration-backups');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  try { chmodSync(directory, 0o700); } catch { /* Windows ACLs are managed by the user account. */ }
  const temporary = join(directory, '.pre-migration-' + randomUUID() + '.tmp');
  const backup = join(directory, 'pre-migration-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID() + '.sqlite');
  try {
    client.exec("VACUUM INTO '" + temporary.replace(/'/g, "''") + "'");
    try { chmodSync(temporary, 0o600); } catch { /* Windows ACLs are managed by the user account. */ }
    if (key) encryptPlaintextDatabase(temporary, Database, key);
    const verification = openDatabaseFile(temporary, key);
    try { assertDatabaseIntegrity(verification, 'in a pre-migration backup'); }
    finally { verification.close(); }
    renameSync(temporary, backup);
    return backup;
  } catch (error) {
    removeMigrationTemporaryFiles(temporary);
    throw new Error('Could not create a verified pre-migration backup. Database migrations were not started.', { cause: error });
  }
}

function migratePlaintextDatabase(path: string, key: Buffer): void {
  const plaintext = new Database(path);
  try {
    plaintext.pragma('busy_timeout = 5000');
    const checkpoint = plaintext.pragma('wal_checkpoint(TRUNCATE)') as Array<{ busy: number }>;
    if (checkpoint.some((result) => result.busy !== 0)) {
      throw new Error('The plaintext database is busy. Close other Maxer processes before enabling database encryption.');
    }
    plaintext.pragma('journal_mode = DELETE');
    assertDatabaseIntegrity(plaintext, 'before first-time encryption');
    if (!createPreMigrationBackup(plaintext, key)) {
      throw new Error('Could not create a verified encrypted recovery backup before database encryption.');
    }
    plaintext.pragma("cipher = 'sqlcipher'");
    plaintext.pragma('legacy = 4');
    plaintext.rekey(key);
    assertDatabaseIntegrity(plaintext, 'after first-time encryption');
  } finally {
    plaintext.close();
  }
  const verified = openDatabaseFile(path, key);
  try {
    assertDatabaseIntegrity(verified, 'after reopening the encrypted database');
    verified.pragma('wal_checkpoint(TRUNCATE)');
  } finally {
    verified.close();
  }
}

function openManagedDatabase(path: string, key: Buffer | null): Database.Database {
  if (!key) {
    if (existsSync(path) && statSync(path).size > 0 && !hasPlaintextSqliteHeader(path)) {
      throw new Error('This Maxer database is encrypted, but no database key was provided. Start it through Electron or supply the matching MAXER_DATABASE_KEY. The database was not modified.');
    }
    const plaintext = new Database(path);
    plaintext.prepare('SELECT name FROM sqlite_master LIMIT 1').get();
    return plaintext;
  }
  if (existsSync(path) && hasPlaintextSqliteHeader(path)) migratePlaintextDatabase(path, key);
  return openDatabaseFile(path, key);
}
function removeMigrationTemporaryFiles(path: string): void {
  for (const file of [path, path + '-wal', path + '-shm', path + '-journal']) {
    if (existsSync(file)) rmSync(file, { force: true });
  }
}

function pruneMigrationBackups(directory: string, maximum = 10): void {
  const retained = readdirSync(directory).flatMap((name) => {
    if (!name.startsWith('pre-migration-') || !name.endsWith('.sqlite')) return [];
    const path = join(directory, name);
    try {
      const info = lstatSync(path);
      if (!info.isFile() || info.isSymbolicLink()) return [];
      return [{ path, modifiedAt: info.mtimeMs }];
    } catch { return []; }
  }).toSorted((left, right) => right.modifiedAt - left.modifiedAt);
  for (const item of retained.slice(Math.max(0, maximum))) rmSync(item.path, { force: true });
}

function applyMigrations(client: Database.Database, pending: string[]): void {
  for (const name of pending) {
    const migration = readFileSync(resolve(process.cwd(), 'drizzle', name), 'utf8');
    if (name === '0015_expand_source_kinds.sql' || name === '0019_public_page_sources.sql' || name === '0033_expand_public_ats_source_kinds.sql' || name === '0045_expand_verified_ats_source_kinds.sql' || name === '0046_add_workday_source_kind.sql' || name === '0047_expand_workable_personio_source_kinds.sql' || name === '0050_careeronestop_government_jobs.sql' || name === '0054_jooble_source_kind.sql' || name === '0056_enterprise_ats_sharding_policy_expiry.sql' || name === '0090_auto_apply_custom_employer_pages.sql' || name === '0101_expand_browser_assistance_adapter_registry.sql' || name === '0132_himalayas_source_kind.sql' || name === '0145_remotive_source_kind.sql') {
      client.pragma('foreign_keys = OFF');
      try {
        client.exec('BEGIN IMMEDIATE');
        try {
          const alreadyApplied = client.prepare('SELECT 1 FROM schema_migrations WHERE name = ?').get(name);
          if (!alreadyApplied) {
            client.exec(migration);
            client.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run(name, new Date().toISOString());
          }
          client.exec('COMMIT');
        } catch (error) {
          client.exec('ROLLBACK');
          throw error;
        }
      } finally {
        client.pragma('foreign_keys = ON');
      }
      const violations = client.pragma('foreign_key_check') as unknown[];
      if (violations.length > 0) throw new Error('Source migration left database foreign-key violations.');
    } else {
      client.transaction(() => {
        const alreadyApplied = client.prepare('SELECT 1 FROM schema_migrations WHERE name = ?').get(name);
        if (alreadyApplied) return;
        client.exec(migration);
        client.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run(name, new Date().toISOString());
      }).immediate();
    }
  }
}

function preflightMigrations(client: Database.Database, pending: string[], key: Buffer | null): void {
  if (pending.length === 0) return;
  const hasWorkspaceTables = client.prepare(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'schema_migrations' LIMIT 1"
  ).get();
  if (!hasWorkspaceTables) return;
  assertDatabaseIntegrity(client, 'before migration');
  const backup = createPreMigrationBackup(client, key);
  if (!backup) throw new Error('Could not create a pre-migration backup. Database migrations were not started.');
  const dryRun = backup + '.dry-run-' + randomUUID();
  try {
    copyFileSync(backup, dryRun);
    try { chmodSync(dryRun, 0o600); } catch { /* POSIX permissions are unavailable on Windows. */ }
    const rehearsal = openDatabaseFile(dryRun, key);
    try {
      rehearsal.pragma('foreign_keys = ON');
      rehearsal.pragma('busy_timeout = 5000');
      applyMigrations(rehearsal, pending);
      assertDatabaseIntegrity(rehearsal, 'during migration rehearsal');
    } finally {
      rehearsal.close();
      removeMigrationTemporaryFiles(dryRun);
    }
  } catch (error) {
    removeMigrationTemporaryFiles(dryRun);
    throw new Error('Migration rehearsal failed. The live database was left unchanged and a pre-migration backup was retained.', { cause: error });
  }
}

function runMigrations(client: Database.Database, key: Buffer | null): boolean {
  client.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const migrations = ['0001_initial.sql', '0002_manual_job_url.sql', '0003_match_exclusions.sql', '0004_scheduled_worker.sql', '0005_source_health_history.sql', '0006_resume_documents.sql', '0007_resume_profile.sql', '0008_resume_tailorings.sql', '0009_cover_letters.sql', '0010_document_revisions.sql', '0011_ai_consent.sql', '0012_application_preparation.sql', '0013_application_browser_url.sql', '0014_custom_boards.sql', '0015_expand_source_kinds.sql', '0016_enhanced_search_preferences.sql', '0017_source_access_policies.sql', '0018_custom_feeds.sql', '0019_public_page_sources.sql', '0020_source_request_budgets.sql', '0021_connected_accounts.sql', '0022_credential_vault.sql', '0023_credential_provider_links.sql', '0024_application_automation.sql', '0025_user_controlled_application_submission.sql', '0026_browser_lifecycle.sql', '0027_expand_browser_assistance_providers.sql', '0028_application_materials.sql', '0029_application_submission_runs.sql', '0030_discovery_presets_notifications.sql', '0031_analytics_categories_plugins.sql', '0032_reclassify_builtin_categories.sql', '0033_expand_public_ats_source_kinds.sql', '0034_local_ai.sql', '0035_local_ai_context_default.sql', '0036_local_ai_low_memory_default.sql', '0037_requirement_matches.sql', '0038_work_arrangement_preference.sql', '0039_matching_preferences.sql', '0040_currency_rates.sql', '0041_job_search_fts.sql', '0042_preference_hardness.sql', '0043_recommendation_engine.sql', '0044_recommendation_platform.sql', '0045_expand_verified_ats_source_kinds.sql', '0046_add_workday_source_kind.sql', '0047_expand_workable_personio_source_kinds.sql', '0048_source_ingestion_funnel.sql', '0049_source_crawl_queue.sql', '0050_careeronestop_government_jobs.sql', '0051_job_description_hashes.sql', '0052_distributed_source_crawl_hosts.sql', '0053_source_http_cache.sql', '0054_jooble_source_kind.sql', '0055_source_http_host_limits.sql', '0056_enterprise_ats_sharding_policy_expiry.sql', '0057_resumable_source_page_crawls.sql', '0058_web_data_commons_employer_discoveries.sql', '0059_job_posting_availability_checks.sql', '0060_employer_board_verifications.sql', '0061_discovery_resolution_and_mailbox.sql', '0062_resumable_crawl_dedup.sql', '0063_source_discovery_fetch_funnel.sql', '0064_employer_discovery_verification.sql', '0065_distributed_cluster_coordination.sql', '0066_ai_consent_delivery_outcomes.sql', '0067_application_document_exports.sql', '0068_structured_resume_profile.sql', '0069_uploaded_resume_document_exports.sql', '0070_auto_tailor_applications.sql', '0071_labor_market_data.sql', '0072_progress_gamification.sql', '0073_plugin_runtime.sql', '0074_plugin_storage.sql', '0075_international_labor_market.sql', '0076_first_run_onboarding.sql', '0077_advanced_local_ai.sql', '0078_ai_task_permissions.sql', '0079_workspace_lock_preferences.sql', '0080_career_discovery.sql', '0081_match_scoring_signals.sql', '0082_source_access_defaults.sql', '0083_custom_feed_permissions.sql', '0084_application_permission_defaults.sql', '0085_application_board_permission_inheritance.sql', '0086_browser_extension_connections.sql', '0087_auto_apply_browser_settings.sql', '0088_auto_apply_reviewed_answers.sql', '0089_browser_session_visibility.sql', '0090_auto_apply_custom_employer_pages.sql', '0091_browser_debug_preference.sql', '0092_reusable_application_answers.sql', '0093_browser_session_leases.sql', '0094_application_pause_reason_codes.sql', '0095_submission_email_evidence.sql', '0096_mailbox_confirmation_scan_state.sql', '0097_application_form_checkpoints.sql', '0098_diagnostic_events.sql', '0099_application_submission_duplicate_override.sql', '0100_application_submission_snapshots.sql', '0101_expand_browser_assistance_adapter_registry.sql', '0102_application_resume_prewarms.sql', '0103_employer_application_mapping_config.sql', '0104_local_ai_retrieval_intelligence.sql', '0105_discovery_intelligence.sql', '0106_resume_preparation_intelligence.sql', '0107_application_workflow_ux.sql', '0108_application_outcome_snapshot.sql', '0109_architecture_query_indexes.sql', '0110_local_ai_runtime_sha256.sql', '0111_vault_kdf_metadata.sql', '0112_local_ai_custom_model_sha256.sql', '0113_federated_job_tombstones.sql', '0114_federated_source_tombstones.sql', '0115_database_key_metadata.sql', '0116_career_discovery_hub.sql', '0117_career_learning_resources.sql', '0118_career_learning_recommendation_preferences.sql', '0119_career_workspaces.sql', '0120_career_task_ratings.sql', '0121_onet_job_zones.sql', '0122_correct_onet_job_zone_groups.sql', '0123_onet_career_skills.sql', '0124_expand_progress_event_types.sql', '0125_progress_cosmetics.sql', '0126_progress_campaign_rewards.sql', '0127_browser_channel_preference.sql', '0128_browser_tor_preferences.sql', '0129_resume_builder_documents.sql', '0130_resume_builder_designs.sql', '0131_resume_builder_custom_templates.sql', '0132_himalayas_source_kind.sql', '0133_application_submission_document_provenance.sql', '0134_application_interview_preparation.sql', '0135_application_offer_evaluation.sql', '0136_coming_up_planner_items.sql', '0137_job_decision_events.sql', '0138_external_ai_provider_credentials.sql', '0139_resume_builder_design_studio_scope.sql', '0140_resume_builder_academic_templates.sql', '0141_custom_feed_health_history.sql', '0142_source_health_stats_index.sql', '0143_professional_development.sql', '0144_ecosystem_integrations.sql', '0145_remotive_source_kind.sql', '0146_workspace_personalization_sync.sql', '0147_workspace_sync_profile_deletions.sql', '0148_workspace_deletion_intents.sql', '0149_profile_evidence_provenance.sql', '0150_resume_profile_skill_evidence.sql', '0151_onet_occupation_evidence.sql', '0152_onet_education_categories.sql', '0153_onet_work_context_categories.sql'];
  const pending = migrations.filter((name) =>
    !client.prepare('SELECT 1 FROM schema_migrations WHERE name = ?').get(name)
  );
  if (pending.length === 0) return false;

  preflightMigrations(client, pending, key);
  applyMigrations(client, pending);
  assertDatabaseIntegrity(client, 'after migration');
  const backupDirectory = join(getDataDirectory(), 'migration-backups');
  if (existsSync(backupDirectory)) pruneMigrationBackups(backupDirectory);
  return true;
}

function seedApplicationPlatforms(client: Database.Database): void {
  const upsert = client.prepare(
    'INSERT INTO application_platforms (id, display_name, category, platform_group) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET display_name = excluded.display_name, category = excluded.category, platform_group = excluded.platform_group'
  );
  client.transaction(() => {
    for (const platform of APPLICATION_PLATFORM_CATALOG) {
      upsert.run(platform.id, platform.label, platform.category, platform.group);
    }
  })();
}

export function getDatabase(): { sqlite: Database.Database; orm: MaxerDatabase } {
  if (sqlite && orm) return { sqlite, orm };
  process.umask(0o077);
  const directory = getDataDirectory();
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  try { chmodSync(directory, 0o700); } catch { /* Windows ACLs are managed by the user account. */ }
  const filePath = resolve(directory, 'maxer.sqlite');
  const key = getDatabaseEncryptionKey();
  return withDatabaseBootstrapLock(directory, () => {
    cleanupGuestProfileAfterRestart(directory);
    const client = openManagedDatabase(filePath, key);
    try {
      try { chmodSync(filePath, 0o600); } catch { /* Windows ACLs are managed by the user account. */ }
      client.pragma('journal_mode = WAL');
      client.pragma('foreign_keys = ON');
      client.pragma('temp_store = MEMORY');
      client.pragma('busy_timeout = 5000');
      client.pragma('synchronous = NORMAL');
      const migrationsApplied = runMigrations(client, key);
      if (key) {
        client.prepare(
          "INSERT OR IGNORE INTO database_key_metadata (id, key_version, cipher, created_at) VALUES (1, 1, 'sqlcipher-4', ?)"
        ).run(new Date().toISOString());
      }
      seedApplicationPlatforms(client);
      if (migrationsApplied) client.pragma('optimize');
      const database = drizzle(client, { schema });
      delete process.env.MAXER_DATABASE_KEY;
      sqlite = client;
      orm = database;
      return { sqlite: client, orm: database };
    } catch (error) {
      client.close();
      sqlite = undefined;
      orm = undefined;
      throw error;
    }
  });
}
export function isDatabaseEncrypted(): boolean {
  const path = join(getDataDirectory(), 'maxer.sqlite');
  return existsSync(path) && !hasPlaintextSqliteHeader(path);
}

export function removeMigrationBackups(): void {
  const directory = join(getDataDirectory(), 'migration-backups');
  if (!existsSync(directory)) return;
  const info = lstatSync(directory);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error('Refusing to remove an unexpected migration backup path.');
  }
  rmSync(directory, { recursive: true, force: true });
}
