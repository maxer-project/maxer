import { desc, sql } from 'drizzle-orm';
import { foreignKey, blob, check, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const owners = sqliteTable('owners', {
  id: integer('id').primaryKey(),
  passwordHash: text('password_hash').notNull(),
  createdAt: text('created_at').notNull()
}, (table) => [check('owners_singleton', sql`${table.id} = 1`)]);

export const sessions = sqliteTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  ownerId: integer('owner_id').notNull().references(() => owners.id, { onDelete: 'cascade' }),
  createdAt: text('created_at').notNull(),
  expiresAt: text('expires_at').notNull(),
  lastSeenAt: text('last_seen_at').notNull()
}, (table) => [index('sessions_expiry_idx').on(table.expiresAt)]);

export const browserExtensionConnections = sqliteTable('browser_extension_connections', {
  id: text('id').primaryKey(),
  ownerId: integer('owner_id').notNull().references(() => owners.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  permissionsJson: text('permissions_json').notNull().default('["jobs:read","jobs:write"]'),
  createdAt: text('created_at').notNull(),
  lastUsedAt: text('last_used_at'),
  revokedAt: text('revoked_at')
}, (table) => [
  check('browser_extension_connection_name_check', sql`length(${table.name}) between 1 and 80`),
  index('browser_extension_connections_owner_idx').on(table.ownerId, table.revokedAt, table.createdAt)
]);

export const preferences = sqliteTable('preferences', {
  id: integer('id').primaryKey(),
  locationLabel: text('location_label').notNull().default('Minneapolis–Saint Paul, MN'),
  postalCode: text('postal_code'),
  radiusMiles: integer('radius_miles').notNull().default(25),
  employmentTypesJson: text('employment_types_json').notNull().default('["fulltime","parttime"]'),
  includeRemote: integer('include_remote', { mode: 'boolean' }).notNull().default(false),
  remoteRegionPreference: text('remote_region_preference').notNull().default('any'),
  lastDiscoveryVisitAt: text('last_discovery_visit_at'),
  preferredWorkArrangement: text('preferred_work_arrangement').notNull().default('any'),
  includeContract: integer('include_contract', { mode: 'boolean' }).notNull().default(false),
  includeGovernmentJobs: integer('include_government_jobs', { mode: 'boolean' }).notNull().default(true),
  minimumPayCents: integer('minimum_pay_cents'),
  searchQuery: text('search_query').notNull().default(''),
  targetTitlesJson: text('target_titles_json').notNull().default('[]'),
  requiredKeywordsJson: text('required_keywords_json').notNull().default('[]'),
  preferredKeywordsJson: text('preferred_keywords_json').notNull().default('[]'),
  excludedKeywordsJson: text('excluded_keywords_json').notNull().default('[]'),
  maxPostingAgeDays: integer('max_posting_age_days'),
  softRequiredKeywordsJson: text('soft_required_keywords_json').notNull().default('[]'),
  softExcludedKeywordsJson: text('soft_excluded_keywords_json').notNull().default('[]'),
  allowedCompaniesJson: text('allowed_companies_json').notNull().default('[]'),
  preferredCompaniesJson: text('preferred_companies_json').notNull().default('[]'),
  blockedCompaniesJson: text('blocked_companies_json').notNull().default('[]'),
  preferredIndustriesJson: text('preferred_industries_json').notNull().default('[]'),
  preferredShiftsJson: text('preferred_shifts_json').notNull().default('[]'),
  matchScoringSignalsJson: text('match_signals_json').notNull().default('[{"id":"qualification","label":"Qualification fit","type":"builtin","enabled":true,"weight":40},{"id":"experience","label":"Relevant work experience","type":"builtin","enabled":false,"weight":0},{"id":"education","label":"Education requirements","type":"builtin","enabled":false,"weight":0},{"id":"skills","label":"Required skills","type":"builtin","enabled":false,"weight":0},{"id":"certifications","label":"Certifications and licenses","type":"builtin","enabled":false,"weight":0},{"id":"role","label":"Role relevance","type":"builtin","enabled":true,"weight":20},{"id":"location","label":"Location fit","type":"builtin","enabled":true,"weight":12},{"id":"compensation","label":"Compensation","type":"builtin","enabled":true,"weight":8},{"id":"employment","label":"Employment fit","type":"builtin","enabled":true,"weight":5},{"id":"freshness","label":"Posting freshness","type":"builtin","enabled":true,"weight":4},{"id":"keywords","label":"Keywords","type":"builtin","enabled":true,"weight":4},{"id":"employer","label":"Employer preference","type":"builtin","enabled":true,"weight":2},{"id":"industry","label":"Industry preference","type":"builtin","enabled":true,"weight":2},{"id":"schedule","label":"Schedule preference","type":"builtin","enabled":true,"weight":1},{"id":"behavior","label":"Your job-search history","type":"builtin","enabled":true,"weight":2},{"id":"plugins","label":"Plugin adjustments","type":"builtin","enabled":false,"weight":0}]'),
  maxCommuteMinutes: integer('max_commute_minutes').notNull().default(45),
  minimumPayHard: integer('minimum_pay_hard', { mode: 'boolean' }).notNull().default(true),
  maxPostingAgeHard: integer('max_posting_age_hard', { mode: 'boolean' }).notNull().default(true),
  maxCommuteHard: integer('max_commute_hard', { mode: 'boolean' }).notNull().default(false),
  workArrangementHard: integer('work_arrangement_hard', { mode: 'boolean' }).notNull().default(false),
  preferredIndustriesHard: integer('preferred_industries_hard', { mode: 'boolean' }).notNull().default(false),
  preferredShiftsHard: integer('preferred_shifts_hard', { mode: 'boolean' }).notNull().default(false),
  recommendationFocus: text('recommendation_focus').notNull().default('balanced'),
  includeStretchRoles: integer('include_stretch_roles', { mode: 'boolean' }).notNull().default(true),
  recommendationExplorationPercent: integer('recommendation_exploration_percent').notNull().default(10),
  recommendationRelevanceWeight: integer('recommendation_relevance_weight').notNull().default(34),
  recommendationQualificationWeight: integer('recommendation_qualification_weight').notNull().default(22),
  recommendationPayWeight: integer('recommendation_pay_weight').notNull().default(14),
  recommendationCommuteWeight: integer('recommendation_commute_weight').notNull().default(8),
  recommendationFreshnessWeight: integer('recommendation_freshness_weight').notNull().default(8),
  recommendationCompanyWeight: integer('recommendation_company_weight').notNull().default(6),
  recommendationQualityWeight: integer('recommendation_quality_weight').notNull().default(8),
  recommendationBehaviorDecayDays: integer('recommendation_behavior_decay_days').notNull().default(180),
  recommendationFeedbackDecayDays: integer('recommendation_feedback_decay_days').notNull().default(120),
  recommendationMaxPerCompany: integer('recommendation_max_per_company').notNull().default(2),
  recommendationMaxPerSource: integer('recommendation_max_per_source').notNull().default(3),
  recommendationExplorationStrategy: text('recommendation_exploration_strategy').notNull().default('balanced'),
  recommendationSemanticEnabled: integer('recommendation_semantic_enabled', { mode: 'boolean' }).notNull().default(true),
  recommendationEmbeddingDimensions: integer('recommendation_embedding_dimensions').notNull().default(768),
  recommendationRerankerEnabled: integer('recommendation_reranker_enabled', { mode: 'boolean' }).notNull().default(false),
  recommendationQualityTolerance: text('recommendation_quality_tolerance').notNull().default('balanced'),
  autoTailorApplications: integer('auto_tailor_applications', { mode: 'boolean' }).notNull().default(false),
  browserHeadless: integer('browser_headless', { mode: 'boolean' }).notNull().default(false),
  browserChannel: text('browser_channel').notNull().default('chromium'),
  browserTorEnabled: integer('browser_tor_enabled', { mode: 'boolean' }).notNull().default(false),
  browserTorPort: integer('browser_tor_port').notNull().default(9050),
  browserDebugEnabled: integer('browser_debug_enabled', { mode: 'boolean' }).notNull().default(false),
  autoUseReviewedApplicationAnswers: integer('auto_use_reviewed_application_answers', { mode: 'boolean' }).notNull().default(false),
  applicationPermissionDefaultsJson: text('application_permission_defaults_json').notNull().default('["open","autofill","screening"]'),
  lastApplicationResumeChoice: text('last_application_resume_choice'),
  lastApplicationTemplate: text('last_application_template').notNull().default('ats'),
  applicationQueueMaxConcurrency: integer('application_queue_max_concurrency').notNull().default(1),
  applicationQueueDailyQuota: integer('application_queue_daily_quota').notNull().default(3),
  applicationFollowUpDays: integer('application_follow_up_days').notNull().default(7),
  marketDataRefreshHours: integer('market_data_refresh_hours').notNull().default(24),
  marketDataProvider: text('market_data_provider').notNull().default('bls'),
  marketDataScope: text('market_data_scope').notNull().default('world'),
  marketDataCountryCode: text('market_data_country_code').notNull().default('USA'),
  sessionIdleTimeoutMinutes: integer('session_idle_timeout_minutes').notNull().default(30),
  vaultIdleTimeoutMinutes: integer('vault_idle_timeout_minutes').notNull().default(5),
  onboardingCompletedAt: text('onboarding_completed_at'),
  progressRemindersEnabled: integer('progress_reminders_enabled', { mode: 'boolean' }).notNull().default(false),
  progressReminderFrequency: text('progress_reminder_frequency').notNull().default('weekly'),
  progressReminderTime: text('progress_reminder_time').notNull().default('18:00'),
  progressReminderTimezone: text('progress_reminder_timezone').notNull().default('America/Chicago'),
  progressReminderLastKey: text('progress_reminder_last_key'),
  progressEquippedTitle: text('progress_equipped_title'),
  progressEquippedFrame: text('progress_equipped_frame').notNull().default('standard'),
  browserNotificationsEnabled: integer('browser_notifications_enabled', { mode: 'boolean' }).notNull().default(false),
  emailNotificationsEnabled: integer('email_notifications_enabled', { mode: 'boolean' }).notNull().default(false),
  notificationEmail: text('notification_email'),
  notifyNewJobs: integer('notify_new_jobs', { mode: 'boolean' }).notNull().default(true),
  notifyActionRequired: integer('notify_action_required', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
});



export const progressEvents = sqliteTable('progress_events', {
  id: text('id').primaryKey(),
  eventKey: text('event_key').notNull().unique(),
  eventType: text('event_type').notNull(),
  points: integer('points').notNull(),
  createdAt: text('created_at').notNull()
}, (table) => [
  check('progress_events_type_check', sql`${table.eventType} IN ('job_saved','application_created','application_applied','interview','offer','resume_tailored','cover_letter_created','career_assessment_completed','career_saved','career_plan_step_completed','achievement_bonus','goal_bonus','quest_bonus','chapter_bonus')`),
  index('progress_events_created_idx').on(table.createdAt),
  index('progress_events_type_date_idx').on(table.eventType, table.createdAt)
]);

export const progressAchievements = sqliteTable('progress_achievements', {
  achievementId: text('achievement_id').primaryKey(),
  unlockedAt: text('unlocked_at').notNull()
});

export const progressGoals = sqliteTable('progress_goals', {
  period: text('period').notNull(),
  metric: text('metric').notNull(),
  target: integer('target').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [primaryKey({ columns: [table.period, table.metric] })]);

export const progressGoalCompletions = sqliteTable('progress_goal_completions', {
  completionKey: text('completion_key').primaryKey(),
  period: text('period').notNull(),
  metric: text('metric').notNull(),
  periodStart: text('period_start').notNull(),
  completedAt: text('completed_at').notNull()
}, (table) => [index('progress_goal_completions_period_idx').on(table.period, table.periodStart)]);

export const laborMarketCache = sqliteTable('labor_market_cache', {
  id: integer('id').primaryKey(),
  snapshotJson: text('snapshot_json'),
  fetchedAt: text('fetched_at'),
  nextRefreshAt: text('next_refresh_at').notNull(),
  refreshLeaseExpiresAt: text('refresh_lease_expires_at'),
  lastError: text('last_error')
}, (table) => [check('labor_market_cache_singleton', sql`${table.id} = 1`)]);

export const currencyRates = sqliteTable('currency_rates', {
  currencyCode: text('currency_code').primaryKey(),
  usdPerUnit: real('usd_per_unit').notNull(),
  rateDate: text('rate_date').notNull(),
  fetchedAt: text('fetched_at').notNull(),
  source: text('source').notNull()
}, (table) => [check('currency_rates_positive_check', sql`${table.usdPerUnit} > 0`)]);

export const searchPresets = sqliteTable('search_presets', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  preferencesJson: text('preferences_json').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [uniqueIndex('search_presets_name_unique').on(sql.raw('lower(name)')), index('search_presets_updated_idx').on(table.updatedAt)]);

export const workspacePersonalizationProfiles = sqliteTable('workspace_personalization_profiles', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  preferencesJson: text('preferences_json').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('workspace_personalization_profile_name_check', sql`length(${table.name}) between 1 and 80`),
  check('workspace_personalization_profile_description_check', sql`length(${table.description}) <= 300`),
  uniqueIndex('workspace_personalization_profiles_name_unique').on(sql.raw('lower(name)')),
  index('workspace_personalization_profiles_updated_idx').on(table.updatedAt)
]);

export const workspaceSyncProfileDeletions = sqliteTable('workspace_sync_profile_deletions', {
  profileId: text('profile_id').primaryKey(),
  deletedAt: text('deleted_at').notNull()
}, (table) => [
  check('workspace_sync_profile_deletion_id_check', sql`length(${table.profileId}) between 1 and 80`),
  index('workspace_sync_profile_deletions_deleted_idx').on(table.deletedAt)
]);

export const workspaceSyncImports = sqliteTable('workspace_sync_imports', {
  bundleId: text('bundle_id').primaryKey(),
  fingerprint: text('fingerprint').notNull(),
  importedAt: text('imported_at').notNull(),
  importedCount: integer('imported_count').notNull().default(0)
}, (table) => [
  check('workspace_sync_import_fingerprint_check', sql`length(${table.fingerprint}) = 64`),
  check('workspace_sync_import_count_check', sql`${table.importedCount} between 0 and 30`)
]);

export const searchActivity = sqliteTable('search_activity', {
  id: text('id').primaryKey(),
  searchQuery: text('search_query').notNull().default(''),
  locationLabel: text('location_label').notNull().default(''),
  filtersJson: text('filters_json').notNull().default('{}'),
  resultCount: integer('result_count').notNull().default(0),
  createdAt: text('created_at').notNull()
}, (table) => [index('search_activity_pattern_idx').on(table.createdAt, table.searchQuery)]);

export const notifications = sqliteTable('notifications', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  href: text('href'),
  dedupeKey: text('dedupe_key').notNull().unique(),
  readAt: text('read_at'),
  emailSentAt: text('email_sent_at'),
  emailAttemptedAt: text('email_attempted_at'),
  emailAttempts: integer('email_attempts').notNull().default(0),
  emailError: text('email_error'),
  createdAt: text('created_at').notNull()
}, (table) => [check('notification_kind_check', sql`${table.kind} in ('new_jobs','action_required','system')`), index('notifications_created_idx').on(table.createdAt), index('notifications_email_idx').on(table.emailSentAt, table.emailAttempts, table.createdAt)]);

export const applicationPlatforms = sqliteTable('application_platforms', {
  id: text('id').primaryKey(),
  displayName: text('display_name').notNull(),
  category: text('category').notNull(),
  platformGroup: text('platform_group').notNull()
}, (table) => [
  check('application_platform_category_check', sql`${table.category} in ('ATS','Job board','Career portal','Other')`),
  check('application_platform_group_check', sql`${table.platformGroup} in ('common','additional')`)
]);

export const connectedAccounts = sqliteTable('connected_accounts', {
  id: text('id').primaryKey(),
  platformId: text('platform_id').notNull().references(() => applicationPlatforms.id, { onDelete: 'restrict' }),
  displayName: text('display_name').notNull(),
  loginIdentifier: text('login_identifier'),
  status: text('status').notNull().default('not_connected'),
  notes: text('notes'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('connected_account_name_check', sql`length(${table.displayName}) between 1 and 120`),
  check('connected_account_status_check', sql`${table.status} in ('not_connected','connected','needs_attention','disabled')`),
  check('connected_account_identifier_check', sql`${table.loginIdentifier} is null or length(${table.loginIdentifier}) <= 320`),
  check('connected_account_notes_check', sql`${table.notes} is null or length(${table.notes}) <= 1000`),
  index('connected_account_platform_idx').on(table.platformId, table.status),
  index('connected_account_updated_idx').on(table.updatedAt)
]);

export const vaultConfig = sqliteTable('vault_config', {
  id: integer('id').primaryKey(),
  version: integer('version').notNull(),
  masterSalt: text('master_salt').notNull(),
  masterWrappedKey: text('master_wrapped_key').notNull(),
  recoverySalt: text('recovery_salt').notNull(),
  recoveryWrappedKey: text('recovery_wrapped_key').notNull(),
  kdfAlgorithm: text('kdf_algorithm').notNull().default('scrypt'),
  kdfVersion: integer('kdf_version').notNull().default(1),
  scryptN: integer('scrypt_n').notNull().default(131072),
  scryptR: integer('scrypt_r').notNull().default(8),
  scryptP: integer('scrypt_p').notNull().default(1),
  scryptMaxmem: integer('scrypt_maxmem').notNull().default(268435456),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [check('vault_config_singleton', sql`${table.id} = 1`), check('vault_config_version_check', sql`${table.version} = 1`)]);

export const vaultCredentials = sqliteTable('vault_credentials', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().unique().references(() => connectedAccounts.id, { onDelete: 'cascade' }),
  ciphertext: text('ciphertext').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [index('vault_credentials_updated_idx').on(table.updatedAt)]);

export const vaultUnlockAttempts = sqliteTable('vault_unlock_attempts', {
  id: integer('id').primaryKey(),
  windowStartedAt: text('window_started_at').notNull(),
  attempts: integer('attempts').notNull().default(0)
}, (table) => [check('vault_unlock_attempts_singleton', sql`${table.id} = 1`), check('vault_unlock_attempts_count_check', sql`${table.attempts} >= 0`)]);

export const credentialProviderLinks = sqliteTable('credential_provider_links', {
  accountId: text('account_id').primaryKey().references(() => connectedAccounts.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  itemRef: text('item_ref').notNull(),
  itemTitle: text('item_title').notNull(),
  vaultName: text('vault_name'),
  itemUrl: text('item_url').notNull(),
  linkedAt: text('linked_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('credential_provider_link_provider_check', sql`${table.provider} in ('keepassxc','bitwarden','1password','protonpass')`),
  check('credential_provider_link_ref_check', sql`length(${table.itemRef}) between 1 and 4096`),
  check('credential_provider_link_title_check', sql`length(${table.itemTitle}) between 1 and 256`),
  check('credential_provider_link_url_check', sql`length(${table.itemUrl}) between 1 and 2048`),
  index('credential_provider_links_provider_idx').on(table.provider, table.itemTitle)
]);

export const sourceConfigurations = sqliteTable('source_configurations', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull(),
  displayName: text('display_name').notNull(),
  identifier: text('identifier').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
  lastSuccessAt: text('last_success_at'),
  lastErrorAt: text('last_error_at'),
  lastErrorCode: text('last_error_code'),
  lastTestedAt: text('last_tested_at'),
  lastTestError: text('last_test_error')
}, (table) => [check('source_kind_check', sql`${table.kind} in ('greenhouse','lever','ashby','breezy','recruitee','teamtailor','workday','smartrecruiters','workable','personio','jobicy','remoteok','adzuna','usajobs','careeronestop','jooble','bamboohr','jazzhr','rippling','paylocity','ukg','oracle_recruiting','successfactors','icims','neogov','himalayas','remotive','public_page')`)]);

export const sourceHttpHostLimits = sqliteTable('source_http_host_limits', {
  host: text('host').primaryKey(),
  nextRequestAt: text('next_request_at'),
  cooldownUntil: text('cooldown_until'),
  throttleStreak: integer('throttle_streak').notNull().default(0),
  updatedAt: text('updated_at').notNull()
}, (table) => [index('source_http_host_limits_next_idx').on(table.nextRequestAt, table.cooldownUntil)]);

export const jobAlertMailboxMessages = sqliteTable('job_alert_mailbox_messages', {
  mailboxKey: text('mailbox_key').notNull(),
  messageUid: text('message_uid').notNull(),
  messageId: text('message_id'),
  contentHash: text('content_hash').notNull(),
  status: text('status').notNull(),
  importedCount: integer('imported_count').notNull().default(0),
  attempts: integer('attempts').notNull().default(1),
  lastError: text('last_error'),
  receivedAt: text('received_at').notNull(),
  processedAt: text('processed_at')
}, (table) => [
  primaryKey({ columns: [table.mailboxKey, table.messageUid] }),
  check('job_alert_mailbox_status_check', sql`${table.status} in ('imported','ignored','rejected','failed')`),
  index('job_alert_mailbox_content_idx').on(table.mailboxKey, table.contentHash),
  index('job_alert_mailbox_status_idx').on(table.mailboxKey, table.status, table.receivedAt)
]);

export const employerBoardDiscoveries = sqliteTable('employer_board_discoveries', {
  domain: text('domain').primaryKey(),
  sampleUrl: text('sample_url').notNull(),
  jobPostingRecords: integer('job_posting_records').notNull().default(0),
  samplesJson: text('samples_json').notNull().default('[]'),
  filesJson: text('files_json').notNull().default('[]'),
  sourceRelease: text('source_release').notNull().default('wdc-jobposting'),
  firstSeenAt: text('first_seen_at').notNull(),
  lastSeenAt: text('last_seen_at').notNull(),
  resolvedKind: text('resolved_kind'),
  resolvedIdentifier: text('resolved_identifier'),
  resolutionStatus: text('resolution_status').notNull().default('unresolved'),
  lastResolvedAt: text('last_resolved_at'),
  displayName: text('display_name'),
  canonicalCareersUrl: text('canonical_careers_url'),
  nameSource: text('name_source')
}, (table) => [
  check('employer_discovery_domain_check', sql`length(${table.domain}) between 3 and 253`),
  check('employer_discovery_count_check', sql`${table.jobPostingRecords} >= 0`),
  index('employer_discovery_rank_idx').on(table.jobPostingRecords, table.lastSeenAt)
]);

export const customBoards = sqliteTable('custom_boards', {
  id: text('id').primaryKey(),
  displayName: text('display_name').notNull(),
  boardUrl: text('board_url').notNull(),
  platformId: text('platform_id').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('custom_board_name_check', sql`length(${table.displayName}) between 1 and 120`),
  check('custom_board_url_check', sql`length(${table.boardUrl}) between 1 and 2048`),
  index('custom_board_enabled_idx').on(table.enabled, table.displayName)
]);

export const customFeeds = sqliteTable('custom_feeds', {
  id: text('id').primaryKey(),
  displayName: text('display_name').notNull(),
  feedUrl: text('feed_url').notNull(),
  feedFormat: text('feed_format').notNull(),
  permissionBasis: text('permission_basis').notNull(),
  termsUrl: text('terms_url').notNull(),
  accessConfirmed: integer('access_confirmed', { mode: 'boolean' }).notNull().default(false),
  permissionsJson: text('permissions_json').notNull().default('{}'),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
  lastCheckedAt: text('last_checked_at'),
  lastError: text('last_error'),
  lastJobCount: integer('last_job_count').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('custom_feed_format_check', sql`${table.feedFormat} in ('auto','rss','atom','json')`),
  check('custom_feed_permission_basis_check', sql`${table.permissionBasis} in ('api_documentation','terms_of_service','partner_agreement','written_authorization')`),
  check('custom_feed_enabled_check', sql`${table.enabled} in (0,1)`),
  index('custom_feeds_enabled_idx').on(table.enabled, table.displayName)
]);

export const customFeedHealthEvents = sqliteTable('custom_feed_health_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  feedId: text('feed_id').notNull().references(() => customFeeds.id, { onDelete: 'cascade' }),
  status: text('status').notNull(),
  checkedAt: text('checked_at').notNull(),
  durationMs: integer('duration_ms').notNull().default(0),
  jobCount: integer('job_count').notNull().default(0),
  detectedFormat: text('detected_format'),
  errorMessage: text('error_message')
}, (table) => [
  check('custom_feed_health_status_check', sql`${table.status} in ('success','failure')`),
  check('custom_feed_health_duration_check', sql`${table.durationMs} >= 0`),
  check('custom_feed_health_jobs_check', sql`${table.jobCount} >= 0`),
  check('custom_feed_health_format_check', sql`${table.detectedFormat} is null or ${table.detectedFormat} in ('rss','atom','json')`),
  index('custom_feed_health_history_feed_idx').on(table.feedId, desc(table.id))
]);

export const jobPostings = sqliteTable('job_postings', {
  id: text('id').primaryKey(),
  canonicalKey: text('canonical_key').notNull().unique(),
  title: text('title').notNull(),
  employerName: text('employer_name').notNull(),
  locationText: text('location_text'),
  employmentType: text('employment_type'),
  employmentRelationship: text('employment_relationship'),
  workArrangement: text('work_arrangement'),
  payMinCents: integer('pay_min_cents'),
  payMaxCents: integer('pay_max_cents'),
  payPeriod: text('pay_period'),
  currency: text('currency'),
  descriptionText: text('description_text'),
  descriptionHash: text('description_hash'),
  isGovernment: integer('is_government', { mode: 'boolean' }).notNull().default(false),
  manualUrl: text('manual_url'),
  postedAt: text('posted_at'),
  status: text('status').notNull().default('unknown'),
  firstSeenAt: text('first_seen_at').notNull(),
  lastSeenAt: text('last_seen_at').notNull(),
  lastVerifiedAt: text('last_verified_at'),
  validThrough: text('valid_through'),
  repostCount: integer('repost_count').notNull().default(0),
  remoteRegion: text('remote_region'),
  locationLatitude: real('location_latitude'),
  locationLongitude: real('location_longitude'),
  locationGeocodedAt: text('location_geocoded_at'),
  likelyStale: integer('likely_stale', { mode: 'boolean' }).notNull().default(false)
}, (table) => [index('job_postings_last_seen_idx').on(table.lastSeenAt), index('job_postings_valid_through_idx').on(table.validThrough), index('job_postings_likely_stale_idx').on(table.likelyStale, table.status), check('job_status_check', sql`${table.status} in ('active','stale','closed','unknown')`), check('job_repost_count_check', sql`${table.repostCount} >= 0`)]);

export const jobPostingDedupSignatures = sqliteTable('job_posting_dedup_signatures', {
  jobPostingId: text('job_posting_id').primaryKey().references(() => jobPostings.id, { onDelete: 'cascade' }),
  employerKey: text('employer_key').notNull(),
  titleKey: text('title_key').notNull(),
  locationKey: text('location_key').notNull().default(''),
  titleTokensJson: text('title_tokens_json').notNull().default('[]'),
  descriptionTokensJson: text('description_tokens_json').notNull().default('[]'),
  descriptionHash: text('description_hash'),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  index('job_posting_dedup_lookup_idx').on(table.employerKey, table.locationKey, table.updatedAt)
]);

export const jobPostingAvailability = sqliteTable('job_posting_availability', {
  jobPostingId: text('job_posting_id').primaryKey().references(() => jobPostings.id, { onDelete: 'cascade' }),
  url: text('url').notNull(),
  status: text('status').notNull().default('unknown'),
  httpStatus: integer('http_status'),
  failureStreak: integer('failure_streak').notNull().default(0),
  lastCheckedAt: text('last_checked_at'),
  nextCheckAt: text('next_check_at'),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('job_posting_availability_status_check', sql`${table.status} in ('active','closed','unknown')`),
  index('job_posting_availability_due_idx').on(table.nextCheckAt, table.status)
]);

export const jobSourceRecords = sqliteTable('job_source_records', {
  id: text('id').primaryKey(),
  jobPostingId: text('job_posting_id').notNull().references(() => jobPostings.id, { onDelete: 'cascade' }),
  sourceConfigurationId: text('source_configuration_id').notNull().references(() => sourceConfigurations.id, { onDelete: 'cascade' }),
  sourceJobId: text('source_job_id').notNull(),
  sourceUrl: text('source_url'),
  applyUrl: text('apply_url'),
  retrievedAt: text('retrieved_at').notNull()
}, (table) => [uniqueIndex('job_source_external_unique').on(table.sourceConfigurationId, table.sourceJobId), index('job_source_job_idx').on(table.jobPostingId), index('job_source_job_recent_idx').on(table.jobPostingId, desc(table.retrievedAt), desc(table.id))]);

export const jobRepostEvents = sqliteTable('job_repost_events', {
  id: text('id').primaryKey(),
  jobPostingId: text('job_posting_id').notNull().references(() => jobPostings.id, { onDelete: 'cascade' }),
  sourceConfigurationId: text('source_configuration_id').references(() => sourceConfigurations.id, { onDelete: 'set null' }),
  sourceJobId: text('source_job_id').notNull(),
  previousPostedAt: text('previous_posted_at'),
  postedAt: text('posted_at'),
  contentHash: text('content_hash'),
  detectedAt: text('detected_at').notNull()
}, (table) => [uniqueIndex('job_repost_events_identity_unique').on(table.jobPostingId, table.sourceConfigurationId, table.sourceJobId, table.postedAt), index('job_repost_events_job_idx').on(table.jobPostingId, table.detectedAt)]);

export const jobIdentityClusters = sqliteTable('job_identity_clusters', {
  clusterKey: text('cluster_key').primaryKey(),
  canonicalJobPostingId: text('canonical_job_posting_id').notNull().references(() => jobPostings.id, { onDelete: 'cascade' }),
  memberCount: integer('member_count').notNull().default(1),
  employerAtsSourceId: text('employer_ats_source_id').references(() => sourceConfigurations.id, { onDelete: 'set null' }),
  canonicalSourcePriority: integer('canonical_source_priority').notNull().default(100),
  updatedAt: text('updated_at').notNull()
}, (table) => [index('job_identity_clusters_canonical_idx').on(table.canonicalJobPostingId), check('job_identity_clusters_member_count_check', sql`${table.memberCount} >= 1`)]);

export const jobIdentityClusterMembers = sqliteTable('job_identity_cluster_members', {
  jobPostingId: text('job_posting_id').primaryKey().references(() => jobPostings.id, { onDelete: 'cascade' }),
  clusterKey: text('cluster_key').notNull().references(() => jobIdentityClusters.clusterKey, { onDelete: 'cascade' }),
  sourceConfigurationId: text('source_configuration_id').references(() => sourceConfigurations.id, { onDelete: 'set null' }),
  sourcePriority: integer('source_priority').notNull().default(100),
  updatedAt: text('updated_at').notNull()
}, (table) => [index('job_identity_cluster_members_cluster_idx').on(table.clusterKey, table.sourcePriority), check('job_identity_cluster_members_priority_check', sql`${table.sourcePriority} >= 0`)]);

export const customFeedJobRecords = sqliteTable('custom_feed_job_records', {
  id: text('id').primaryKey(),
  feedId: text('feed_id').notNull().references(() => customFeeds.id, { onDelete: 'cascade' }),
  jobPostingId: text('job_posting_id').notNull().references(() => jobPostings.id, { onDelete: 'cascade' }),
  sourceJobId: text('source_job_id').notNull(),
  sourceUrl: text('source_url'),
  applyUrl: text('apply_url'),
  retrievedAt: text('retrieved_at').notNull()
}, (table) => [
  uniqueIndex('custom_feed_external_unique').on(table.feedId, table.sourceJobId),
  index('custom_feed_job_records_job_idx').on(table.jobPostingId),
  index('custom_feed_job_recent_idx').on(table.jobPostingId, desc(table.retrievedAt), desc(table.id))
]);

export const jobMatches = sqliteTable('job_matches', {
  id: text('id').primaryKey(),
  jobPostingId: text('job_posting_id').notNull().references(() => jobPostings.id, { onDelete: 'cascade' }),
  score: integer('score').notNull(),
  breakdownJson: text('breakdown_json').notNull(),
  reasonsJson: text('reasons_json').notNull(),
  requirementMatchesJson: text('requirement_matches_json').notNull().default('[]'),
  excluded: integer('excluded', { mode: 'boolean' }).notNull().default(false),
  exclusionReason: text('exclusion_reason'),
  scoringVersion: integer('scoring_version').notNull().default(1),
  evaluatedAt: text('evaluated_at').notNull()
}, (table) => [uniqueIndex('job_match_unique').on(table.jobPostingId), check('job_match_score_check', sql`${table.score} between 0 and 100`)]);

export const jobDispositions = sqliteTable('job_dispositions', {
  id: text('id').primaryKey(),
  jobPostingId: text('job_posting_id').notNull().references(() => jobPostings.id, { onDelete: 'cascade' }),
  state: text('state').notNull(),
  updatedAt: text('updated_at').notNull(),
  reason: text('reason')
}, (table) => [uniqueIndex('job_disposition_unique').on(table.jobPostingId), check('job_disposition_state_check', sql`${table.state} in ('saved','hidden','seen','applied')`)]);

export const jobDecisionEvents = sqliteTable('job_decision_events', {
  id: text('id').primaryKey(),
  jobPostingId: text('job_posting_id').notNull().references(() => jobPostings.id, { onDelete: 'cascade' }),
  decision: text('decision').notNull(),
  reason: text('reason'),
  createdAt: text('created_at').notNull()
}, (table) => [
  check('job_decision_event_decision_check', sql`${table.decision} in ('interested','apply','pass','revisit')`),
  check('job_decision_event_reason_check', sql`${table.reason} is null or length(${table.reason}) <= 500`),
  index('job_decision_events_job_created_idx').on(table.jobPostingId, desc(table.createdAt), desc(table.id)),
  index('job_decision_events_decision_created_idx').on(table.decision, desc(table.createdAt))
]);

export const applications = sqliteTable('applications', {
  id: text('id').primaryKey(),
  jobPostingId: text('job_posting_id').notNull().references(() => jobPostings.id),
  status: text('status').notNull(),
  appliedAt: text('applied_at'),
  appliedResumeVariant: text('applied_resume_variant'),
  appliedTailoringEnabled: integer('applied_tailoring_enabled', { mode: 'boolean' }),
  followUpAt: text('follow_up_at'),
  followUpNotifiedAt: text('follow_up_notified_at'),
  notes: text('notes'),
  preparationChecklistJson: text('preparation_checklist_json').notNull().default('{}'),
  interviewPreparationJson: text('interview_preparation_json').notNull().default('{}'),
  offerEvaluationJson: text('offer_evaluation_json').notNull().default('{}'),
  finalReviewedAt: text('final_reviewed_at'),
  browserApplicationUrl: text('browser_application_url'),
  selectedResumeId: text('selected_resume_id').references(() => resumeDocuments.id, { onDelete: 'set null' }),
  selectedTailoringId: text('selected_tailoring_id').references(() => resumeTailorings.id, { onDelete: 'set null' }),
  selectedCoverLetterId: text('selected_cover_letter_id').references(() => coverLetters.id, { onDelete: 'set null' }),
  attachmentsJson: text('attachments_json').notNull().default('[]'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [uniqueIndex('application_job_unique').on(table.jobPostingId), check('application_status_check', sql`${table.status} in ('saved','preparing','ready','applied','assessment','interview_requested','interview_scheduled','offer','rejected','withdrawn','closed')`)]);

export const applicationStatusEvents = sqliteTable('application_status_events', {
  id: text('id').primaryKey(),
  applicationId: text('application_id').notNull().references(() => applications.id, { onDelete: 'cascade' }),
  fromStatus: text('from_status'),
  toStatus: text('to_status').notNull(),
  occurredAt: text('occurred_at').notNull(),
  note: text('note')
}, (table) => [index('application_events_app_idx').on(table.applicationId, table.occurredAt)]);

export const applicationDocumentExports = sqliteTable('application_document_exports', {
  id: text('id').primaryKey(),
  applicationId: text('application_id').notNull().references(() => applications.id, { onDelete: 'cascade' }),
  documentType: text('document_type').notNull(),
  documentId: text('document_id').notNull(),
  documentVersion: integer('document_version').notNull(),
  format: text('format').notNull(),
  fileSha256: text('file_sha256').notNull(),
  byteLength: integer('byte_length').notNull(),
  exportedAt: text('exported_at').notNull()
}, (table) => [
  check('application_document_export_type_check', sql`${table.documentType} in ('resume_tailoring','cover_letter','uploaded_resume')`),
  check('application_document_export_format_check', sql`${table.format} in ('txt','pdf','docx')`),
  check('application_document_export_version_check', sql`${table.documentVersion} > 0`),
  check('application_document_export_hash_check', sql`length(${table.fileSha256}) = 64`),
  index('application_document_export_application_idx').on(table.applicationId, table.exportedAt),
  index('application_document_export_document_idx').on(table.documentType, table.documentId, table.documentVersion)
]);

export const searchRuns = sqliteTable('search_runs', {
  id: text('id').primaryKey(),
  status: text('status').notNull(),
  startedAt: text('started_at').notNull(),
  completedAt: text('completed_at'),
  sourceCount: integer('source_count').notNull().default(0),
  resultCount: integer('result_count').notNull().default(0),
  errorCount: integer('error_count').notNull().default(0)
});

export const sourceRequestEvents = sqliteTable('source_request_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  sourceConfigurationId: text('source_configuration_id').notNull().references(() => sourceConfigurations.id, { onDelete: 'cascade' }),
  requestedAt: text('requested_at').notNull()
}, (table) => [index('source_request_events_window_idx').on(table.sourceConfigurationId, table.requestedAt)]);

export const sourceHealthEvents = sqliteTable('source_health_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  sourceConfigurationId: text('source_configuration_id').notNull().references(() => sourceConfigurations.id, { onDelete: 'cascade' }),
  searchRunId: text('search_run_id').references(() => searchRuns.id, { onDelete: 'set null' }),
  status: text('status').notNull(),
  startedAt: text('started_at').notNull(),
  completedAt: text('completed_at').notNull(),
  durationMs: integer('duration_ms').notNull(),
  jobsReturned: integer('jobs_returned').notNull().default(0),
  jobsDiscovered: integer('jobs_discovered').notNull().default(0),
  jobsFetched: integer('jobs_fetched').notNull().default(0),
  jobsParsed: integer('jobs_parsed').notNull().default(0),
  jobsStored: integer('jobs_stored').notNull().default(0),
  jobsDeduplicated: integer('jobs_deduplicated').notNull().default(0),
  jobsExcluded: integer('jobs_excluded').notNull().default(0),
  rejectedJobs: integer('rejected_jobs').notNull().default(0),
  exclusionReasonsJson: text('exclusion_reasons_json').notNull().default('{}'),
  errorCode: text('error_code'),
  errorMessage: text('error_message')
}, (table) => [
  check('source_health_status_check', sql`${table.status} in ('success','failure')`),
  check('source_health_duration_check', sql`${table.durationMs} >= 0`),
  check('source_health_jobs_check', sql`${table.jobsReturned} >= 0 AND ${table.jobsDiscovered} >= 0 AND ${table.jobsFetched} >= 0`),
  index('source_health_history_source_idx').on(table.sourceConfigurationId, desc(table.id)),
  index('source_health_history_run_idx').on(table.searchRunId),
  index('source_health_stats_source_date_idx').on(table.sourceConfigurationId, desc(table.completedAt))
]);

export const sourceCrawlState = sqliteTable('source_crawl_state', {
  sourceConfigurationId: text('source_configuration_id').primaryKey().references(() => sourceConfigurations.id, { onDelete: 'cascade' }),
  crawlTier: text('crawl_tier').notNull().default('active'),
  nextCrawlAt: text('next_crawl_at').notNull(),
  consecutiveFailures: integer('consecutive_failures').notNull().default(0),
  zeroJobStreak: integer('zero_job_streak').notNull().default(0),
  lastAttemptAt: text('last_attempt_at'),
  lastSucceededAt: text('last_succeeded_at'),
  lastJobCount: integer('last_job_count').notNull().default(0),
  crawlShard: integer('crawl_shard').notNull().default(0),
  cursorJson: text('cursor_json'),
  leaseOwner: text('lease_owner'),
  leaseExpiresAt: text('lease_expires_at'),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('source_crawl_tier_check', sql`${table.crawlTier} in ('hot','active','cold')`),
  index('source_crawl_due_idx').on(table.nextCrawlAt, table.crawlTier)
]);

export const sourceCrawlCheckpointJobs = sqliteTable('source_crawl_checkpoint_jobs', {
  sourceConfigurationId: text('source_configuration_id').notNull().references(() => sourceConfigurations.id, { onDelete: 'cascade' }),
  sourceJobId: text('source_job_id').notNull(),
  jobJson: text('job_json').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  primaryKey({ columns: [table.sourceConfigurationId, table.sourceJobId] }),
  index('source_crawl_checkpoint_updated_idx').on(table.sourceConfigurationId, table.updatedAt)
]);

export const sourceCrawlControl = sqliteTable('source_crawl_control', {
  id: text('id').primaryKey(),
  nextStartAt: text('next_start_at'),
  leaseOwner: text('lease_owner'),
  leaseExpiresAt: text('lease_expires_at'),
  updatedAt: text('updated_at').notNull()
}, (table) => [check('source_crawl_control_singleton', sql`${table.id} = 'primary'`)]);

export const auditEvents = sqliteTable('audit_events', {
  id: text('id').primaryKey(),
  eventType: text('event_type').notNull(),
  entityType: text('entity_type'),
  entityId: text('entity_id'),
  createdAt: text('created_at').notNull()
}, (table) => [index('audit_created_idx').on(table.createdAt)]);

export const loginAttempts = sqliteTable('login_attempts', {
  id: integer('id').primaryKey(),
  windowStartedAt: text('window_started_at').notNull(),
  attempts: integer('attempts').notNull().default(0)
});

export const scheduledTasks = sqliteTable('scheduled_tasks', {
  id: text('id').primaryKey(),
  taskType: text('task_type').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
  intervalMinutes: integer('interval_minutes').notNull().default(1440),
  nextRunAt: text('next_run_at'),
  leaseOwner: text('lease_owner'),
  leaseExpiresAt: text('lease_expires_at'),
  attempts: integer('attempts').notNull().default(0),
  lastError: text('last_error'),
  lastCompletedAt: text('last_completed_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('scheduled_task_type_check', sql`${table.taskType} = 'search'`),
  check('scheduled_task_interval_check', sql`${table.intervalMinutes} between 60 and 10080`),
  index('scheduled_task_due_idx').on(table.enabled, table.nextRunAt)
]);

export const workerHeartbeats = sqliteTable('worker_heartbeats', {
  workerId: text('worker_id').primaryKey(),
  startedAt: text('started_at').notNull(),
  heartbeatAt: text('heartbeat_at').notNull()
}, (table) => [index('worker_heartbeat_time_idx').on(table.heartbeatAt)]);


export const resumeDocuments = sqliteTable('resume_documents', {
  id: text('id').primaryKey(),
  originalFilename: text('original_filename').notNull(),
  mediaType: text('media_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  sha256: text('sha256').notNull(),
  storageKey: text('storage_key').notNull().unique(),
  createdAt: text('created_at').notNull()
}, (table) => [
  check('resume_filename_check', sql`length(${table.originalFilename}) between 1 and 180`),
  check('resume_media_type_check', sql`${table.mediaType} in ('application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document')`),
  check('resume_size_check', sql`${table.sizeBytes} between 1 and 10485760`),
  check('resume_sha256_check', sql`length(${table.sha256}) = 64`),
  index('resume_documents_created_idx').on(table.createdAt)
]);

export const resumeProfileEntries = sqliteTable('resume_profile_entries', {
  id: text('id').primaryKey(),
  profileId: integer('profile_id').notNull().references(() => resumeProfiles.id, { onDelete: 'cascade' }),
  sourceResumeId: text('source_resume_id').references(() => resumeDocuments.id, { onDelete: 'set null' }),
  section: text('section').notNull(),
  entryType: text('entry_type').notNull(),
  groupId: text('group_id'),
  sortOrder: integer('sort_order').notNull(),
  category: text('category'),
  title: text('title'),
  organization: text('organization'),
  startDate: text('start_date'),
  endDate: text('end_date'),
  value: text('value').notNull(),
  sourceText: text('source_text').notNull(),
  evidenceHash: text('evidence_hash').notNull(),
  origin: text('origin').notNull().default('manual'),
  verificationStatus: text('verification_status').notNull().default('confirmed'),
  confirmedAt: text('confirmed_at').notNull().default(''),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('resume_profile_entry_origin_check', sql`${table.origin} in ('resume_import','manual')`),
  check('resume_profile_entry_verification_check', sql`${table.verificationStatus} in ('confirmed','updated_after_confirmation')`),
  check('resume_profile_entry_section_check', sql`${table.section} in ('experience','skills','education','certifications','projects','volunteer','awards','languages')`),
  check('resume_profile_entry_type_check', sql`${table.entryType} in ('experience','experience_bullet','skill','education','certification','project','volunteer','award','language')`),
  check('resume_profile_entry_hash_check', sql`length(${table.evidenceHash}) = 64`),
  index('resume_profile_entries_section_idx').on(table.profileId, table.section, table.sortOrder),
  index('resume_profile_entries_group_idx').on(table.groupId, table.sortOrder),
  index('resume_profile_entries_provenance_idx').on(table.profileId, table.origin, table.verificationStatus)
]);

export const resumeProfileSkillAssessments = sqliteTable('resume_profile_skill_assessments', {
  skillEntryId: text('skill_entry_id').primaryKey().references(() => resumeProfileEntries.id, { onDelete: 'cascade' }),
  proficiencyLevel: text('proficiency_level').notNull(),
  confirmedAt: text('confirmed_at').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('resume_profile_skill_proficiency_check', sql`${table.proficiencyLevel} in ('foundational','working','proficient','advanced')`),
  index('resume_profile_skill_assessments_confirmed_idx').on(table.confirmedAt)
]);

export const resumeProfileSkillEvidence = sqliteTable('resume_profile_skill_evidence', {
  id: text('id').primaryKey(),
  skillEntryId: text('skill_entry_id').notNull().references(() => resumeProfileEntries.id, { onDelete: 'cascade' }),
  evidenceEntryId: text('evidence_entry_id').notNull().references(() => resumeProfileEntries.id, { onDelete: 'cascade' }),
  confirmedAt: text('confirmed_at').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('resume_profile_skill_evidence_distinct_check', sql`${table.skillEntryId} <> ${table.evidenceEntryId}`),
  uniqueIndex('resume_profile_skill_evidence_unique').on(table.skillEntryId, table.evidenceEntryId),
  index('resume_profile_skill_evidence_source_idx').on(table.evidenceEntryId)
]);

export const resumeProfiles = sqliteTable('resume_profiles', {
  id: integer('id').primaryKey(),
  sourceResumeId: text('source_resume_id').references(() => resumeDocuments.id, { onDelete: 'set null' }),
  profileJson: text('profile_json').notNull(),
  confirmedAt: text('confirmed_at').notNull()
}, (table) => [
  check('resume_profile_singleton', sql`${table.id} = 1`),
  index('resume_profile_confirmed_idx').on(table.confirmedAt)
]);

export const resumeTailorings = sqliteTable('resume_tailorings', {
  id: text('id').primaryKey(),
  jobPostingId: text('job_posting_id').notNull().references(() => jobPostings.id, { onDelete: 'cascade' }),
  sourceProfileJson: text('source_profile_json').notNull(),
  jobSnapshotJson: text('job_snapshot_json').notNull(),
  contentJson: text('content_json').notNull(),
  analysisJson: text('analysis_json').notNull(),
  status: text('status').notNull().default('draft'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('resume_tailoring_status_check', sql`${table.status} in ('draft','confirmed')`),
  index('resume_tailorings_job_idx').on(table.jobPostingId, table.createdAt),
  index('resume_tailorings_status_idx').on(table.status, table.updatedAt)
]);

export const coverLetters = sqliteTable('cover_letters', {
  id: text('id').primaryKey(),
  jobPostingId: text('job_posting_id').notNull().references(() => jobPostings.id, { onDelete: 'cascade' }),
  sourceProfileJson: text('source_profile_json').notNull(),
  jobSnapshotJson: text('job_snapshot_json').notNull(),
  contentJson: text('content_json').notNull(),
  analysisJson: text('analysis_json').notNull(),
  status: text('status').notNull().default('draft'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('cover_letter_status_check', sql`${table.status} in ('draft','confirmed')`),
  index('cover_letters_job_idx').on(table.jobPostingId, table.createdAt),
  index('cover_letters_status_idx').on(table.status, table.updatedAt)
]);


export const resumeTailoringRevisions = sqliteTable('resume_tailoring_revisions', {
  id: text('id').primaryKey(),
  resumeTailoringId: text('resume_tailoring_id').notNull().references(() => resumeTailorings.id, { onDelete: 'cascade' }),
  version: integer('version').notNull(),
  status: text('status').notNull(),
  contentJson: text('content_json').notNull(),
  changeNote: text('change_note'),
  createdAt: text('created_at').notNull()
}, (table) => [
  check('resume_tailoring_revision_version_check', sql`${table.version} > 0`),
  check('resume_tailoring_revision_status_check', sql`${table.status} in ('draft','confirmed')`),
  uniqueIndex('resume_tailoring_revision_unique').on(table.resumeTailoringId, table.version),
  index('resume_tailoring_revision_history_idx').on(table.resumeTailoringId, table.createdAt)
]);

export const coverLetterRevisions = sqliteTable('cover_letter_revisions', {
  id: text('id').primaryKey(),
  coverLetterId: text('cover_letter_id').notNull().references(() => coverLetters.id, { onDelete: 'cascade' }),
  version: integer('version').notNull(),
  status: text('status').notNull(),
  contentJson: text('content_json').notNull(),
  changeNote: text('change_note'),
  createdAt: text('created_at').notNull()
}, (table) => [
  check('cover_letter_revision_version_check', sql`${table.version} > 0`),
  check('cover_letter_revision_status_check', sql`${table.status} in ('draft','confirmed')`),
  uniqueIndex('cover_letter_revision_unique').on(table.coverLetterId, table.version),
  index('cover_letter_revision_history_idx').on(table.coverLetterId, table.createdAt)
]);

export const resumeTailoringCache = sqliteTable('resume_tailoring_cache', {
  profileHash: text('profile_hash').notNull(),
  postingHash: text('posting_hash').notNull(),
  template: text('template').notNull(),
  contentJson: text('content_json').notNull(),
  analysisJson: text('analysis_json').notNull(),
  createdAt: text('created_at').notNull()
}, (table) => [
  primaryKey({ columns: [table.profileHash, table.postingHash, table.template] }),
  check('resume_tailoring_cache_profile_hash_check', sql`length(${table.profileHash}) = 64`),
  check('resume_tailoring_cache_posting_hash_check', sql`length(${table.postingHash}) = 64`),
  check('resume_tailoring_cache_template_check', sql`${table.template} in ('ats:standard','modern:standard','compact:standard','executive:standard','ats:extreme','modern:extreme','compact:extreme','executive:extreme')`),
  index('resume_tailoring_cache_created_idx').on(table.createdAt)
]);

export const resumeEvidenceSnippets = sqliteTable('resume_evidence_snippets', {
  id: text('id').primaryKey(),
  sourceEntryId: text('source_entry_id').notNull(),
  sourceEntryLocator: text('source_entry_locator').notNull(),
  sourceEntryHash: text('source_entry_hash').notNull(),
  sourceTextSnapshot: text('source_text_snapshot').notNull(),
  snippetText: text('snippet_text').notNull(),
  reviewedAt: text('reviewed_at').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('resume_evidence_snippet_hash_check', sql`length(${table.sourceEntryHash}) = 64`),
  check('resume_evidence_snippet_text_check', sql`length(${table.snippetText}) between 3 and 1200`),
  index('resume_evidence_snippet_source_idx').on(table.sourceEntryId, table.sourceEntryLocator, table.updatedAt)
]);

export const aiConsentEvents = sqliteTable('ai_consent_events', {
  id: text('id').primaryKey(),
  documentType: text('document_type').notNull(),
  documentId: text('document_id').notNull(),
  provider: text('provider').notNull(),
  model: text('model').notNull(),
  dataCategoriesJson: text('data_categories_json').notNull(),
  payloadHash: text('payload_hash').notNull().default(''),
  outcome: text('outcome').notNull().default('unknown'),
  failureCategory: text('failure_category'),
  consentedAt: text('consented_at').notNull(),
  completedAt: text('completed_at')
}, (table) => [
  check('ai_consent_document_type_check', sql`${table.documentType} in ('resume','cover_letter')`),
  check('ai_consent_outcome_check', sql`${table.outcome} in ('pending','succeeded','failed','unknown')`),
  index('ai_consent_document_idx').on(table.documentType, table.documentId, table.consentedAt),
  index('ai_consent_outcome_idx').on(table.outcome, table.consentedAt)
]);


export const browserProfiles = sqliteTable('browser_profiles', {
  accountId: text('account_id').primaryKey().references(() => connectedAccounts.id, { onDelete: 'cascade' }),
  driver: text('driver').notNull(),
  ciphertext: text('ciphertext').notNull(),
  snapshotBytes: integer('snapshot_bytes').notNull().default(0),
  lastUsedAt: text('last_used_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('browser_profile_driver_check', sql`${table.driver} in ('playwright','nodriver')`),
  check('browser_profile_size_check', sql`${table.snapshotBytes} between 0 and 52428800`)
]);

export const browserAssistanceSessions = sqliteTable('browser_assistance_sessions', {
  id: text('id').primaryKey(),
  applicationId: text('application_id').notNull().references(() => applications.id, { onDelete: 'cascade' }),
  accountId: text('account_id').references(() => connectedAccounts.id, { onDelete: 'set null' }),
  provider: text('provider').notNull(),
  state: text('state').notNull(),
  headless: integer('headless', { mode: 'boolean' }).notNull().default(false),
  attentionType: text('attention_type'),
  attentionMessage: text('attention_message'),
  startedAt: text('started_at').notNull(),
  interruptedAt: text('interrupted_at'),
  instanceId: text('instance_id'),
  heartbeatAt: text('heartbeat_at'),
  leaseExpiresAt: text('lease_expires_at'),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('browser_assistance_provider_check', sql`${table.provider} in ('greenhouse','lever','ashby','workday','icims','smartrecruiters','oracle-taleo','successfactors','bamboohr','adp','ukg','jobvite','workable','jazzhr','breezyhr','recruitee','teamtailor','pinpoint','rippling','comeet','personio','zoho-recruit','avature','phenom','eightfold','clearcompany','dayforce','paylocity','paycom','careerplug','applicantpro','jobscore','fountain','workstream','hireology','bullhorn','custom')`),
  check('browser_assistance_state_check', sql`${table.state} in ('running','paused','interrupted','stopped')`),
  index('browser_assistance_application_idx').on(table.applicationId, table.accountId, table.updatedAt),
  index('browser_assistance_lease_idx').on(table.state, table.leaseExpiresAt)
]);

export const applicationAdapters = sqliteTable('application_adapters', {
  id: text('id').primaryKey(),
  platformId: text('platform_id').notNull().references(() => applicationPlatforms.id, { onDelete: 'restrict' }),
  employerName: text('employer_name').notNull(),
  host: text('host').notNull(),
  permissionStatus: text('permission_status').notNull().default('unreviewed'),
  evidenceUrl: text('evidence_url'),
  permissionNotes: text('permission_notes'),
  mappingConfigJson: text('mapping_config_json').notNull().default('{"version":1,"landingPage":{"sourceHost":null,"sourcePathPrefix":"","targetHost":null,"jobIdQueryParameter":null,"jobIdPathSegmentIndex":null,"jobSlugPathSegmentIndex":null,"applyLinkLabels":["apply","apply now","apply for this job","submit application"],"applyLinkSelectors":[],"applicationFormSelectors":[],"applicationPathTemplate":null},"fieldMappings":[]}'),
  allowedCapabilitiesJson: text('allowed_capabilities_json').notNull().default('[]'),
  inheritsPermissionDefaults: integer('inherits_permission_defaults', { mode: 'boolean' }).notNull().default(true),
  maxDailySubmissions: integer('max_daily_submissions').notNull().default(3),
  maxConcurrency: integer('max_concurrency').notNull().default(1),
  reviewedAt: text('reviewed_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('application_adapter_permission_check', sql`${table.permissionStatus} in ('unreviewed','declared','approved','blocked')`),
  uniqueIndex('application_adapter_tenant_unique').on(table.platformId, table.host, table.employerName)
]);

export const applicationSessions = sqliteTable('application_sessions', {
  id: text('id').primaryKey(),
  mode: text('mode').notNull(),
  status: text('status').notNull().default('queued'),
  maxConcurrency: integer('max_concurrency').notNull().default(1),
  dailyQuota: integer('daily_quota').notNull().default(3),
  pauseReason: text('pause_reason'),
  pauseReasonCode: text('pause_reason_code'),
  automaticConsentAt: text('automatic_consent_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  completedAt: text('completed_at')
}, (table) => [
  check('application_session_mode_check', sql`${table.mode} in ('prepare','automatic')`),
  check('application_session_status_check', sql`${table.status} in ('queued','running','paused','stopped','completed','failed')`),
  check('application_session_concurrency_check', sql`${table.maxConcurrency} between 1 and 2`),
  check('application_session_quota_check', sql`${table.dailyQuota} between 1 and 25`),
  check('application_session_pause_reason_code_check', sql`${table.pauseReasonCode} is null or ${table.pauseReasonCode} in ('user_paused','verification_required','browser_interrupted','uncertain_submission','user_input_required','daily_quota_reached','stopped_by_user','manual_review_required')`)
]);

export const applicationSessionItems = sqliteTable('application_session_items', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull().references(() => applicationSessions.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').notNull().references(() => applications.id, { onDelete: 'cascade' }),
  adapterId: text('adapter_id').references(() => applicationAdapters.id, { onDelete: 'set null' }),
  accountId: text('account_id').references(() => connectedAccounts.id, { onDelete: 'set null' }),
  status: text('status').notNull().default('queued'),
  attempts: integer('attempts').notNull().default(0),
  reviewJson: text('review_json'),
  submissionResult: text('submission_result'),
  checkpointStep: integer('checkpoint_step').notNull().default(0),
  checkpointAnswerHash: text('checkpoint_answer_hash'),
  duplicateOverrideConfirmed: integer('duplicate_override_confirmed').notNull().default(0),
  submittedAt: text('submitted_at'),
  lastError: text('last_error'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('application_session_item_checkpoint_step_check', sql`${table.checkpointStep} between 0 and 10000`),
  check('application_session_item_checkpoint_hash_check', sql`${table.checkpointAnswerHash} is null or length(${table.checkpointAnswerHash}) = 64`),
  uniqueIndex('application_session_item_unique').on(table.sessionId, table.applicationId),
  index('application_session_item_queue_idx').on(table.sessionId, table.status, table.createdAt),
  uniqueIndex('application_session_active_application_idx').on(table.applicationId)
    .where(sql`${table.status} in ('queued','preparing','ready','awaiting_approval','submitting','needs_user','paused')`)
]);

export const applicationResumePrewarms = sqliteTable('application_resume_prewarms', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull().references(() => applicationSessions.id, { onDelete: 'cascade' }),
  itemId: text('item_id').notNull().unique().references(() => applicationSessionItems.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').notNull().references(() => applications.id, { onDelete: 'cascade' }),
  status: text('status').notNull().default('queued'),
  attempts: integer('attempts').notNull().default(0),
  availableAt: text('available_at').notNull(),
  leaseOwner: text('lease_owner'),
  leaseExpiresAt: text('lease_expires_at'),
  lastError: text('last_error'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('application_resume_prewarms_status_check', sql.raw("status in ('queued','running','completed','skipped','failed')")),
  check('application_resume_prewarms_attempts_check', sql`${table.attempts} between 0 and 8`),
  index('application_resume_prewarms_due_idx').on(table.status, table.availableAt, table.leaseExpiresAt)
]);

export const applicationSubmissionRuns = sqliteTable('application_submission_runs', {
  id: text('id').primaryKey(),
  applicationId: text('application_id').notNull().references(() => applications.id, { onDelete: 'cascade' }),
  sessionId: text('session_id').notNull().references(() => applicationSessions.id, { onDelete: 'cascade' }),
  sessionItemId: text('session_item_id').notNull().references(() => applicationSessionItems.id, { onDelete: 'cascade' }),
  adapterId: text('adapter_id').references(() => applicationAdapters.id, { onDelete: 'set null' }),
  approvalHash: text('approval_hash').notNull(),
  status: text('status').notNull(),
  manualReviewConfirmedAt: text('manual_review_confirmed_at').notNull(),
  approvedAt: text('approved_at').notNull(),
  startedAt: text('started_at'),
  completedAt: text('completed_at'),
  reviewSnapshotJson: text('review_snapshot_json'),
  confirmationSnapshotJson: text('confirmation_snapshot_json'),
  resultJson: text('result_json'),
  error: text('error'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('application_submission_status_check', sql.raw("status in ('approved','submitting','submitted','failed','uncertain','manual_required','cancelled')")),
  uniqueIndex('application_submission_hash_unique').on(table.applicationId, table.approvalHash),
  uniqueIndex('application_submission_active_unique').on(table.applicationId)
    .where(sql`${table.status} in ('approved','submitting','submitted','uncertain')`),
  index('application_submission_history_idx').on(table.applicationId, table.createdAt)
]);

export const applicationSubmissionDocuments = sqliteTable('application_submission_documents', {
  id: text('id').primaryKey(),
  submissionRunId: text('submission_run_id').notNull().references(() => applicationSubmissionRuns.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').notNull().references(() => applications.id, { onDelete: 'cascade' }),
  documentExportId: text('document_export_id').references(() => applicationDocumentExports.id, { onDelete: 'set null' }),
  documentType: text('document_type'),
  documentId: text('document_id'),
  documentVersion: integer('document_version'),
  format: text('format'),
  filename: text('filename').notNull(),
  fieldLabel: text('field_label').notNull(),
  contentType: text('content_type').notNull(),
  byteLength: integer('byte_length').notNull(),
  fileSha256: text('file_sha256'),
  required: integer('required', { mode: 'boolean' }).notNull(),
  evidenceSource: text('evidence_source').notNull(),
  recordedAt: text('recorded_at').notNull()
}, (table) => [
  check('application_submission_document_type_check', sql.raw("document_type IS NULL OR document_type IN ('resume_tailoring','cover_letter','uploaded_resume')")),
  check('application_submission_document_format_check', sql.raw("format IS NULL OR format IN ('txt','pdf','docx')")),
  check('application_submission_document_version_check', sql.raw('document_version IS NULL OR document_version > 0')),
  check('application_submission_document_size_check', sql.raw('byte_length >= 0')),
  check('application_submission_document_hash_check', sql.raw('file_sha256 IS NULL OR length(file_sha256) = 64')),
  check('application_submission_document_required_check', sql.raw('required IN (0,1)')),
  check('application_submission_document_source_check', sql.raw("evidence_source IN ('maxer_upload_verified','matched_export','employer_file_input')")),
  check('application_submission_document_source_identity_check', sql.raw('((document_type IS NULL AND document_id IS NULL AND document_version IS NULL) OR (document_type IS NOT NULL AND document_id IS NOT NULL AND document_version IS NOT NULL))')),
  check('application_submission_document_export_hash_check', sql.raw('document_export_id IS NULL OR file_sha256 IS NOT NULL')),
  index('application_submission_document_run_idx').on(table.submissionRunId),
  index('application_submission_document_application_idx').on(table.applicationId, table.recordedAt)
]);
export const applicationSubmissionEmailEvidence = sqliteTable('application_submission_email_evidence', {
  id: text('id').primaryKey(),
  submissionRunId: text('submission_run_id').notNull().references(() => applicationSubmissionRuns.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').notNull().references(() => applications.id, { onDelete: 'cascade' }),
  mailboxKey: text('mailbox_key').notNull(),
  messageUid: text('message_uid').notNull(),
  messageId: text('message_id'),
  contentHash: text('content_hash').notNull(),
  senderDomain: text('sender_domain').notNull(),
  subject: text('subject').notNull(),
  messageDate: text('message_date').notNull(),
  matchedSignalsJson: text('matched_signals_json').notNull(),
  messageUrl: text('message_url'),
  recordedAt: text('recorded_at').notNull()
}, (table) => [
  uniqueIndex('application_submission_email_evidence_unique').on(table.submissionRunId, table.contentHash),
  index('application_submission_email_evidence_application_idx').on(table.applicationId, table.messageDate)
]);


export const applicationReplyProposals = sqliteTable('application_reply_proposals', {
  id: text('id').primaryKey(),
  applicationId: text('application_id').notNull().references(() => applications.id, { onDelete: 'cascade' }),
  mailboxKey: text('mailbox_key').notNull(),
  messageUid: text('message_uid').notNull(),
  contentHash: text('content_hash').notNull(),
  classification: text('classification').notNull(),
  proposedStatus: text('proposed_status').notNull(),
  senderDomain: text('sender_domain').notNull(),
  subject: text('subject').notNull(),
  messageDate: text('message_date').notNull(),
  evidenceExcerpt: text('evidence_excerpt').notNull(),
  messageUrl: text('message_url'),
  status: text('status').notNull().default('pending'),
  createdAt: text('created_at').notNull(),
  resolvedAt: text('resolved_at')
}, (table) => [
  check('application_reply_proposal_classification_check', sql`${table.classification} in ('interview','rejection','request')`),
  check('application_reply_proposal_status_check', sql`${table.proposedStatus} in ('interview_requested','rejected','assessment')`),
  check('application_reply_proposal_resolution_check', sql`${table.status} in ('pending','accepted','dismissed')`),
  uniqueIndex('application_reply_proposal_message_unique').on(table.mailboxKey, table.messageUid),
  index('application_reply_proposals_pending_idx').on(table.status, table.messageDate),
  index('application_reply_proposals_application_idx').on(table.applicationId, table.messageDate)
]);

export const applicationAnswerDrafts = sqliteTable('application_answer_drafts', {
  id: text('id').primaryKey(),
  applicationId: text('application_id').notNull().references(() => applications.id, { onDelete: 'cascade' }),
  questionKey: text('question_key').notNull(),
  ciphertext: text('ciphertext').notNull(),
  reviewedAt: text('reviewed_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [uniqueIndex('application_answer_draft_unique').on(table.applicationId, table.questionKey)]);

export const applicationAnswerLibrary = sqliteTable('application_answer_library', {
  questionKey: text('question_key').primaryKey(),
  ciphertext: text('ciphertext').notNull(),
  reviewedAt: text('reviewed_at').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [index('application_answer_library_updated_idx').on(table.updatedAt)]);

export const analyticsEvents = sqliteTable('analytics_events', {
  id: text('id').primaryKey(),
  eventType: text('event_type').notNull(),
  jobPostingId: text('job_posting_id').references(() => jobPostings.id, { onDelete: 'set null' }),
  metadataJson: text('metadata_json').notNull().default('{}'),
  createdAt: text('created_at').notNull()
}, (table) => [
  check('analytics_event_type_check', sql`${table.eventType} in ('job_view','job_saved','job_application_created','job_apply_opened')`),
  index('analytics_events_type_date_idx').on(table.eventType, table.createdAt),
  index('analytics_events_job_idx').on(table.jobPostingId, table.createdAt)
]);

export const recommendationEvents = sqliteTable('recommendation_events', {
  id: text('id').primaryKey(),
  jobPostingId: text('job_posting_id').notNull().references(() => jobPostings.id, { onDelete: 'cascade' }),
  eventType: text('event_type').notNull(),
  section: text('section').notNull().default('unknown'),
  position: integer('position'),
  recommendationScore: integer('recommendation_score'),
  feedbackReason: text('feedback_reason'),
  sessionId: text('session_id'),
  impressionId: text('impression_id'),
  featureVectorJson: text('feature_vector_json').notNull().default('{}'),
  dwellSeconds: integer('dwell_seconds'),
  createdAt: text('created_at').notNull()
}, (table) => [
  check('recommendation_event_type_check', sql`${table.eventType} in ('impression','click','feedback')`),
  check('recommendation_event_section_check', sql`length(${table.section}) between 1 and 40`),
  check('recommendation_event_position_check', sql`${table.position} is null or ${table.position} between 1 and 100`),
  check('recommendation_event_score_check', sql`${table.recommendationScore} is null or ${table.recommendationScore} between 0 and 100`),
  check('recommendation_feedback_reason_check', sql`${table.feedbackReason} is null or ${table.feedbackReason} in ('not_interested','pay_too_low','too_far','too_senior','wrong_industry','wrong_company','low_quality')`),
  index('recommendation_events_created_idx').on(table.createdAt),
  index('recommendation_events_job_idx').on(table.jobPostingId, table.createdAt),
  index('recommendation_events_type_idx').on(table.eventType, table.createdAt),
  index('recommendation_events_session_idx').on(table.sessionId, table.section, table.eventType),
  uniqueIndex('recommendation_events_impression_id_unique').on(table.impressionId).where(sql.raw('impression_id is not null')),
  check('recommendation_event_dwell_check', sql.raw('dwell_seconds is null or dwell_seconds between 0 and 86400'))
]);


export const recommendationSessions = sqliteTable('recommendation_sessions', {
  id: text('id').primaryKey(), profileHash: text('profile_hash').notNull(), modelVersion: integer('model_version').notNull().default(1),
  createdAt: text('created_at').notNull(), expiresAt: text('expires_at').notNull()
}, (table) => [index('recommendation_sessions_created_idx').on(table.createdAt)]);

export const recommendationOutcomes = sqliteTable('recommendation_outcomes', {
  id: text('id').primaryKey(), recommendationEventId: text('recommendation_event_id').references(() => recommendationEvents.id, { onDelete: 'set null' }),
  jobPostingId: text('job_posting_id').notNull().references(() => jobPostings.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').references(() => applications.id, { onDelete: 'set null' }),
  outcomeType: text('outcome_type').notNull(), label: integer('label'), weight: real('weight').notNull().default(1), occurredAt: text('occurred_at').notNull()
}, (table) => [
  check('recommendation_outcome_type_check', sql.raw("outcome_type in ('clicked','saved','applied','assessment','interview_requested','interview_scheduled','offer','rejected','withdrawn','closed','not_interested','low_quality')")),
  check('recommendation_outcome_label_check', sql.raw('label is null or label in (-1,0,1)')),
  check('recommendation_outcome_weight_check', sql.raw('weight > 0 and weight <= 10')),
  index('recommendation_outcomes_event_idx').on(table.recommendationEventId, table.occurredAt),
  index('recommendation_outcomes_job_idx').on(table.jobPostingId, table.occurredAt),
  index('recommendation_outcomes_date_idx').on(table.occurredAt, table.label)
]);

export const recommendationSignalState = sqliteTable('recommendation_signal_state', {
  id: integer('id').primaryKey(), behaviorResetAt: text('behavior_reset_at'), feedbackResetAt: text('feedback_reset_at'), updatedAt: text('updated_at').notNull()
}, (table) => [check('recommendation_signal_state_singleton', sql.raw('id = 1'))]);

export const recommendationTasks = sqliteTable('recommendation_tasks', {
  id: text('id').primaryKey(), taskType: text('task_type').notNull(), dedupeKey: text('dedupe_key').notNull().unique(),
  payloadJson: text('payload_json').notNull().default('{}'), priority: integer('priority').notNull().default(0), availableAt: text('available_at').notNull(),
  leaseOwner: text('lease_owner'), leaseExpiresAt: text('lease_expires_at'), attempts: integer('attempts').notNull().default(0),
  maxAttempts: integer('max_attempts').notNull().default(5), lastError: text('last_error'), completedAt: text('completed_at'),
  createdAt: text('created_at').notNull(), updatedAt: text('updated_at').notNull()
}, (table) => [
  check('recommendation_task_type_check', sql.raw("task_type in ('onet_sync','quality_batch','job_embedding_batch','profile_embedding','recommendation_precompute','model_training')")),
  check('recommendation_task_attempts_check', sql.raw('attempts >= 0 and max_attempts between 1 and 20')),
  index('recommendation_tasks_due_idx').on(table.completedAt, table.availableAt, table.priority),
  index('recommendation_tasks_lease_idx').on(table.leaseExpiresAt)
]);

export const recommendationJobQuality = sqliteTable('recommendation_job_quality', {
  jobPostingId: text('job_posting_id').primaryKey().references(() => jobPostings.id, { onDelete: 'cascade' }),
  qualityScore: integer('quality_score').notNull(), riskLevel: text('risk_level').notNull(), sourceAssurance: text('source_assurance').notNull(),
  signalsJson: text('signals_json').notNull().default('[]'), contentHash: text('content_hash').notNull(), assessedAt: text('assessed_at').notNull()
}, (table) => [
  check('recommendation_quality_score_check', sql.raw('quality_score between 0 and 100')),
  check('recommendation_quality_risk_check', sql.raw("risk_level in ('low','elevated','high','critical')")),
  check('recommendation_quality_source_check', sql.raw("source_assurance in ('platform_host','domain_consistent','unverified','domain_mismatch')")),
  index('recommendation_job_quality_risk_idx').on(table.riskLevel, table.qualityScore)
]);

export const onetOccupations = sqliteTable('onet_occupations', {
  code: text('code').primaryKey(), title: text('title').notNull(), description: text('description').notNull().default('')
});
export const onetOccupationEvidence = sqliteTable('onet_occupation_evidence', {
  occupationCode: text('occupation_code').notNull().references(() => onetOccupations.code, { onDelete: 'cascade' }),
  domain: text('domain').notNull(),
  elementId: text('element_id').notNull(),
  elementName: text('element_name').notNull(),
  scaleId: text('scale_id').notNull(),
  scaleName: text('scale_name').notNull(),
  category: integer('category').notNull().default(-1),
  dataValue: real('data_value').notNull(),
  sampleSize: integer('sample_size'),
  standardError: real('standard_error'),
  lowerCiBound: real('lower_ci_bound'),
  upperCiBound: real('upper_ci_bound'),
  recommendSuppress: integer('recommend_suppress', { mode: 'boolean' }).notNull().default(false),
  notRelevant: integer('not_relevant', { mode: 'boolean' }).notNull().default(false),
  dateUpdated: text('date_updated'),
  domainSource: text('domain_source')
}, (table) => [
  primaryKey({ columns: [table.occupationCode, table.domain, table.elementId, table.scaleId, table.category] }),
  check('onet_occupation_evidence_domain_check', sql.raw("domain IN ('abilities','knowledge','essential-skills','education','work-activities','work-context','task-ratings')")),
  check('onet_occupation_evidence_value_check', sql.raw('data_value BETWEEN 0 AND 100')),
  index('onet_occupation_evidence_domain_idx').on(table.domain, table.scaleId, table.category, table.occupationCode),
  index('onet_occupation_evidence_element_idx').on(table.domain, table.elementId, table.scaleId, table.occupationCode)
]);
export const onetEducationCategories = sqliteTable('onet_education_categories', {
  elementId: text('element_id').notNull(),
  scaleId: text('scale_id').notNull(),
  category: integer('category').notNull(),
  description: text('category_description').notNull()
}, (table) => [
  primaryKey({ columns: [table.elementId, table.scaleId, table.category] })
]);
export const onetWorkContextCategories = sqliteTable('onet_work_context_categories', {
  elementId: text('element_id').notNull(),
  scaleId: text('scale_id').notNull(),
  category: integer('category').notNull(),
  description: text('category_description').notNull()
}, (table) => [
  primaryKey({ columns: [table.elementId, table.scaleId, table.category] })
]);
export const onetOccupationJobZones = sqliteTable('onet_occupation_job_zones', {
  occupationCode: text('occupation_code').primaryKey().references(() => onetOccupations.code, { onDelete: 'cascade' }),
  jobZone: integer('job_zone').notNull()
}, (table) => [
  check('onet_job_zone_check', sql`${table.jobZone} in (2, 3, 4, 5)`),
  index('onet_job_zone_idx').on(table.jobZone, table.occupationCode)
]);
export const onetJobTitles = sqliteTable('onet_job_titles', {
  normalizedTitle: text('normalized_title').primaryKey(), title: text('title').notNull(),
  occupationCode: text('occupation_code').notNull().references(() => onetOccupations.code, { onDelete: 'cascade' })
}, (table) => [index('onet_job_titles_code_idx').on(table.occupationCode)]);
export const onetRelatedOccupations = sqliteTable('onet_related_occupations', {
  occupationCode: text('occupation_code').notNull(),
  relatedCode: text('related_code').notNull().references(() => onetOccupations.code, { onDelete: 'cascade' }),
  relatedTitle: text('related_title').notNull(), relatednessTier: text('relatedness_tier').notNull(), position: integer('position').notNull()
}, (table) => [
  primaryKey({ columns: [table.occupationCode, table.relatedCode] }),
  check('onet_related_position_check', sql.raw('position between 1 and 20')),
  index('onet_related_reverse_idx').on(table.relatedCode, table.occupationCode)
]);

export const onetCareerInterests = sqliteTable('onet_career_interests', {
  occupationCode: text('occupation_code').notNull().references(() => onetOccupations.code, { onDelete: 'cascade' }),
  interestCode: text('interest_code').notNull(),
  interestScore: real('interest_score').notNull()
}, (table) => [
  primaryKey({ columns: [table.occupationCode, table.interestCode] }),
  check('onet_career_interest_code_check', sql.raw("interest_code in ('R','I','A','S','E','C')")),
  check('onet_career_interest_score_check', sql`${table.interestScore} between 0 and 100`),
  index('onet_career_interests_lookup_idx').on(table.interestCode, table.occupationCode)
]);

export const onetOccupationTasks = sqliteTable('onet_occupation_tasks', {
  occupationCode: text('occupation_code').notNull().references(() => onetOccupations.code, { onDelete: 'cascade' }),
  taskId: text('task_id').notNull(),
  taskText: text('task_text').notNull(),
  taskType: text('task_type').notNull().default('Core')
}, (table) => [
  primaryKey({ columns: [table.occupationCode, table.taskId] }),
  index('onet_occupation_tasks_lookup_idx').on(table.occupationCode, table.taskType)
]);

export const onetWorkValues = sqliteTable('onet_work_values', {
  occupationCode: text('occupation_code').notNull().references(() => onetOccupations.code, { onDelete: 'cascade' }),
  valueCode: text('value_code').notNull(),
  valueScore: real('value_score').notNull()
}, (table) => [
  primaryKey({ columns: [table.occupationCode, table.valueCode] }),
  check('onet_work_value_code_check', sql.raw("value_code in ('achievement','independence','recognition','relationships','support','workingConditions')")),
  check('onet_work_value_score_check', sql`${table.valueScore} between 1 and 7`),
  index('onet_work_values_lookup_idx').on(table.valueCode, table.occupationCode)
]);

export const onetOccupationTransferableSkills = sqliteTable('onet_occupation_transferable_skills', {
  occupationCode: text('occupation_code').notNull().references(() => onetOccupations.code, { onDelete: 'cascade' }),
  elementId: text('element_id').notNull(),
  skillName: text('skill_name').notNull(),
  importanceScore: real('importance_score').notNull(),
  levelScore: real('level_score').notNull()
}, (table) => [
  primaryKey({ columns: [table.occupationCode, table.elementId] }),
  check('onet_transferable_importance_check', sql`${table.importanceScore} between 1 and 5`),
  check('onet_transferable_level_check', sql`${table.levelScore} between 0 and 7`),
  index('onet_transferable_skills_lookup_idx').on(table.occupationCode, table.elementId)
]);

export const onetOccupationSoftwareSkills = sqliteTable('onet_occupation_software_skills', {
  occupationCode: text('occupation_code').notNull().references(() => onetOccupations.code, { onDelete: 'cascade' }),
  elementId: text('element_id').notNull(),
  softwareSkill: text('software_skill').notNull(),
  hotTechnology: integer('hot_technology').notNull().default(0),
  inDemand: integer('in_demand').notNull().default(0)
}, (table) => [
  primaryKey({ columns: [table.occupationCode, table.elementId, table.softwareSkill] }),
  check('onet_software_hot_check', sql`${table.hotTechnology} in (0, 1)`),
  check('onet_software_demand_check', sql`${table.inDemand} in (0, 1)`),
  index('onet_software_skills_lookup_idx').on(table.occupationCode, table.softwareSkill)
]);

export const careerAssessments = sqliteTable('career_assessments', {
  id: text('id').primaryKey(),
  answersJson: text('answers_json').notNull(),
  interestProfileJson: text('interest_profile_json').notNull(),
  matchesJson: text('matches_json').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [index('career_assessments_created_idx').on(table.createdAt), index('career_assessments_updated_idx').on(table.updatedAt)]);
export const careerLearningResources = sqliteTable('career_learning_resources', {
  id: text('id').primaryKey(),
  ownerId: integer('owner_id').notNull().references(() => owners.id, { onDelete: 'cascade' }),
  occupationCode: text('occupation_code').notNull(),
  title: text('title').notNull(),
  url: text('url').notNull(),
  category: text('category').notNull(),
  access: text('access').notNull().default('unknown'),
  notes: text('notes').notNull().default(''),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('career_learning_resource_occupation_code_check', sql`length(${table.occupationCode}) = 10`),
  check('career_learning_resource_title_check', sql`length(trim(${table.title})) between 1 and 120`),
  check('career_learning_resource_url_check', sql`length(${table.url}) between 9 and 2048 and substr(${table.url}, 1, 8) = 'https://'`),
  check('career_learning_resource_category_check', sql`${table.category} in ('course','official','practice','community','reference','other')`),
  check('career_learning_resource_access_check', sql`${table.access} in ('free','freemium','paid','unknown')`),
  check('career_learning_resource_notes_check', sql`length(${table.notes}) <= 500`),
  uniqueIndex('career_learning_resources_owner_occupation_url_idx').on(table.ownerId, table.occupationCode, table.url),
  index('career_learning_resources_owner_occupation_idx').on(table.ownerId, table.occupationCode, table.createdAt)
]);

export const careerLearningRecommendationPreferences = sqliteTable('career_learning_recommendation_preferences', {
  ownerId: integer('owner_id').notNull().references(() => owners.id, { onDelete: 'cascade' }),
  occupationCode: text('occupation_code').notNull(),
  resourceUrl: text('resource_url').notNull(),
  hiddenAt: text('hidden_at').notNull()
}, (table) => [
  primaryKey({ columns: [table.ownerId, table.occupationCode, table.resourceUrl] }),
  check('career_learning_recommendation_occupation_check', sql`length(${table.occupationCode}) = 10`),
  check('career_learning_recommendation_url_check', sql`length(${table.resourceUrl}) between 9 and 2048 and substr(${table.resourceUrl}, 1, 8) = 'https://'`),
  index('career_learning_recommendation_owner_occupation_idx').on(table.ownerId, table.occupationCode, table.hiddenAt)
]);

export const careerWorkspaces = sqliteTable('career_workspaces', {
  ownerId: integer('owner_id').notNull().references(() => owners.id, { onDelete: 'cascade' }),
  occupationCode: text('occupation_code').notNull(),
  completedTaskIdsJson: text('completed_task_ids_json').notNull().default('[]'),
  taskRatingsJson: text('task_ratings_json').notNull().default('{}'),
  notes: text('notes').notNull().default(''),
  savedAt: text('saved_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  primaryKey({ columns: [table.ownerId, table.occupationCode] }),
  check('career_workspace_occupation_check', sql`length(${table.occupationCode}) = 10`),
  check('career_workspace_tasks_check', sql`length(${table.completedTaskIdsJson}) <= 4096`),
  check('career_workspace_task_ratings_check', sql`length(${table.taskRatingsJson}) <= 16384`),
  check('career_workspace_notes_check', sql`length(${table.notes}) <= 2000`),
  index('career_workspaces_owner_saved_idx').on(table.ownerId, desc(table.savedAt), table.occupationCode)
]);

export const achievementLibrary = sqliteTable('achievement_library', {
  id: text('id').primaryKey(),
  ownerId: integer('owner_id').notNull().references(() => owners.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  category: text('category').notNull(),
  context: text('context').notNull(),
  action: text('action').notNull(),
  result: text('result').notNull(),
  impact: text('impact').notNull().default(''),
  skillsJson: text('skills_json').notNull().default('[]'),
  evidenceNotes: text('evidence_notes').notNull().default(''),
  evidenceUrl: text('evidence_url'),
  status: text('status').notNull().default('draft'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('achievement_library_title_check', sql`length(trim(${table.title})) between 1 and 120`),
  check('achievement_library_category_check', sql`${table.category} in ('work','project','education','volunteer','community','personal')`),
  check('achievement_library_context_check', sql`length(trim(${table.context})) between 1 and 500`),
  check('achievement_library_action_check', sql`length(trim(${table.action})) between 1 and 1600`),
  check('achievement_library_result_check', sql`length(trim(${table.result})) between 1 and 1200`),
  check('achievement_library_impact_check', sql`length(${table.impact}) <= 240`),
  check('achievement_library_skills_check', sql`length(${table.skillsJson}) <= 4096`),
  check('achievement_library_evidence_notes_check', sql`length(${table.evidenceNotes}) <= 1500`),
  check('achievement_library_evidence_url_check', sql`${table.evidenceUrl} is null or (length(${table.evidenceUrl}) between 9 and 2048 and substr(${table.evidenceUrl},1,8) = 'https://')`),
  check('achievement_library_status_check', sql`${table.status} in ('draft','reviewed')`),
  index('achievement_library_owner_updated_idx').on(table.ownerId, desc(table.updatedAt), desc(table.createdAt))
]);

export const comingUpItems = sqliteTable('coming_up_items', {
  id: text('id').primaryKey(),
  ownerId: integer('owner_id').notNull().references(() => owners.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  scheduledAt: text('scheduled_at').notNull(),
  endsAt: text('ends_at'),
  occupationCode: text('occupation_code'),
  careerTaskId: text('career_task_id'),
  completedAt: text('completed_at'),
  remindedAt: text('reminded_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('coming_up_kind_check', sql`${table.kind} in ('learning_task','personal_event')`),
  check('coming_up_title_check', sql`length(trim(${table.title})) between 1 and 160`),
  check('coming_up_description_check', sql`length(${table.description}) <= 1200`),
  check('coming_up_end_check', sql`${table.endsAt} is null or ${table.endsAt} >= ${table.scheduledAt}`),
  check('coming_up_task_id_check', sql`${table.careerTaskId} is null or ${table.careerTaskId} in ('requirements','reality-check','foundation','practice','evidence','costs','entry-route')`),
  check('coming_up_career_link_check', sql`(${table.occupationCode} is null and ${table.careerTaskId} is null) or (${table.occupationCode} is not null and ${table.careerTaskId} is not null)`),
  check('coming_up_task_kind_check', sql`${table.careerTaskId} is null or ${table.kind} = 'learning_task'`),
  foreignKey({
    name: 'coming_up_career_workspace_fk',
    columns: [table.ownerId, table.occupationCode],
    foreignColumns: [careerWorkspaces.ownerId, careerWorkspaces.occupationCode]
  }).onDelete('cascade'),
  uniqueIndex('coming_up_items_owner_career_task_unique').on(table.ownerId, table.occupationCode, table.careerTaskId),
  index('coming_up_items_owner_schedule_idx').on(table.ownerId, table.scheduledAt, table.completedAt)
]);

export const networkingContacts = sqliteTable('networking_contacts', {
  id: text('id').primaryKey(),
  ownerId: integer('owner_id').notNull().references(() => owners.id, { onDelete: 'cascade' }),
  fullName: text('full_name').notNull(),
  company: text('company').notNull().default(''),
  role: text('role').notNull().default(''),
  email: text('email'),
  phone: text('phone'),
  linkedinUrl: text('linkedin_url'),
  relationshipType: text('relationship_type').notNull(),
  status: text('status').notNull().default('prospect'),
  source: text('source').notNull().default(''),
  notes: text('notes').notNull().default(''),
  nextFollowUpAt: text('next_follow_up_at'),
  lastContactedAt: text('last_contacted_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('networking_contact_name_check', sql`length(trim(${table.fullName})) between 1 and 120`),
  check('networking_contact_relationship_check', sql`${table.relationshipType} in ('recruiter','hiring_manager','colleague','mentor','peer','referral','other')`),
  check('networking_contact_status_check', sql`${table.status} in ('prospect','contacted','connected','inactive')`),
  check('networking_contact_field_lengths_check', sql`length(${table.company}) <= 160 and length(${table.role}) <= 160 and ( ${table.email} is null or length(${table.email}) <= 320 ) and ( ${table.phone} is null or length(${table.phone}) <= 80 ) and ( ${table.linkedinUrl} is null or length(${table.linkedinUrl}) <= 2048 ) and length(${table.source}) <= 160 and length(${table.notes}) <= 4000`),
  index('networking_contacts_owner_name_idx').on(table.ownerId, table.fullName),
  index('networking_contacts_owner_follow_up_idx').on(table.ownerId, table.nextFollowUpAt)
]);

export const networkingInteractions = sqliteTable('networking_interactions', {
  id: text('id').primaryKey(),
  ownerId: integer('owner_id').notNull().references(() => owners.id, { onDelete: 'cascade' }),
  contactId: text('contact_id').notNull().references(() => networkingContacts.id, { onDelete: 'cascade' }),
  applicationId: text('application_id').references(() => applications.id, { onDelete: 'set null' }),
  kind: text('kind').notNull(),
  summary: text('summary').notNull(),
  occurredAt: text('occurred_at').notNull(),
  nextFollowUpAt: text('next_follow_up_at'),
  createdAt: text('created_at').notNull()
}, (table) => [
  check('networking_interaction_kind_check', sql`${table.kind} in ('email','call','meeting','message','event','note')`),
  check('networking_interaction_summary_check', sql`length(trim(${table.summary})) between 1 and 2000`),
  index('networking_interactions_contact_timeline_idx').on(table.ownerId, table.contactId, table.occurredAt)
]);

export const calendarFeedTokens = sqliteTable('calendar_feed_tokens', {
  id: text('id').primaryKey(),
  ownerId: integer('owner_id').notNull().unique().references(() => owners.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: text('created_at').notNull(),
  lastAccessedAt: text('last_accessed_at')
}, (table) => [check('calendar_feed_token_hash_check', sql`length(${table.tokenHash}) = 64`)]);

export const recommendationJobEmbeddings = sqliteTable('recommendation_job_embeddings', {
  jobPostingId: text('job_posting_id').primaryKey().references(() => jobPostings.id, { onDelete: 'cascade' }),
  modelId: text('model_id').notNull(), dimensions: integer('dimensions').notNull(),
  embedding: blob('embedding', { mode: 'buffer' }).notNull(), contentHash: text('content_hash').notNull(), embeddedAt: text('embedded_at').notNull()
}, (table) => [
  check('recommendation_job_embedding_dimensions_check', sql.raw('dimensions between 1 and 4096')),
  index('recommendation_job_embeddings_model_idx').on(table.modelId, table.embeddedAt)
]);
export const recommendationProfileEmbeddings = sqliteTable('recommendation_profile_embeddings', {
  id: integer('id').primaryKey(), modelId: text('model_id').notNull(), dimensions: integer('dimensions').notNull(),
  embedding: blob('embedding', { mode: 'buffer' }).notNull(), profileHash: text('profile_hash').notNull(), embeddedAt: text('embedded_at').notNull()
}, (table) => [
  check('recommendation_profile_embedding_singleton', sql.raw('id = 1')),
  check('recommendation_profile_embedding_dimensions_check', sql.raw('dimensions between 1 and 4096'))
]);

export const recommendationProfileEntryEmbeddings = sqliteTable('recommendation_profile_entry_embeddings', {
  entryId: text('entry_id').primaryKey().references(() => resumeProfileEntries.id, { onDelete: 'cascade' }),
  modelId: text('model_id').notNull(),
  dimensions: integer('dimensions').notNull(),
  embedding: blob('embedding', { mode: 'buffer' }).notNull(),
  contentHash: text('content_hash').notNull(),
  embeddedAt: text('embedded_at').notNull()
}, (table) => [
  check('recommendation_profile_entry_embedding_dimensions_check', sql`${table.dimensions} in (256,768)`),
  check('recommendation_profile_entry_embedding_hash_check', sql`length(${table.contentHash}) = 64`),
  index('recommendation_profile_entry_embeddings_model_idx').on(table.modelId, table.embeddedAt)
]);
export const recommendationRequirementEmbeddings = sqliteTable('recommendation_requirement_embeddings', {
  requirementKey: text('requirement_key').primaryKey(),
  jobPostingId: text('job_posting_id').notNull().references(() => jobPostings.id, { onDelete: 'cascade' }),
  parserVersion: text('parser_version').notNull(),
  canonicalKey: text('canonical_key').notNull(),
  category: text('category').notNull(),
  requirementText: text('requirement_text').notNull(),
  sourceText: text('source_text').notNull(),
  startOffset: integer('start_offset').notNull(),
  endOffset: integer('end_offset').notNull(),
  modelId: text('model_id').notNull(),
  dimensions: integer('dimensions').notNull(),
  embedding: blob('embedding', { mode: 'buffer' }).notNull(),
  contentHash: text('content_hash').notNull(),
  embeddedAt: text('embedded_at').notNull()
}, (table) => [
  check('recommendation_requirement_embedding_dimensions_check', sql`${table.dimensions} in (256,768)`),
  check('recommendation_requirement_embedding_hash_check', sql`length(${table.contentHash}) = 64`),
  check('recommendation_requirement_embedding_offsets_check', sql`${table.startOffset} >= 0 and ${table.endOffset} > ${table.startOffset}`),
  index('recommendation_requirement_embeddings_job_idx').on(table.jobPostingId, table.modelId)
]);
export const localAiRuntimeBenchmarks = sqliteTable('local_ai_runtime_benchmarks', {
  modelId: text('model_id').primaryKey(),
  hardwareFingerprint: text('hardware_fingerprint').notNull(),
  elapsedMs: real('elapsed_ms').notNull(),
  responseChars: integer('response_chars').notNull(),
  benchmarkedAt: text('benchmarked_at').notNull()
});

export const recommendationVectorBenchmarks = sqliteTable('recommendation_vector_benchmarks', {
  id: integer('id').primaryKey(),
  modelId: text('model_id').notNull(),
  sampleSize: integer('sample_size').notNull(),
  float32ElapsedMs: real('float32_elapsed_ms').notNull(),
  int8ElapsedMs: real('int8_elapsed_ms').notNull(),
  int8Top50Overlap: real('int8_top50_overlap').notNull(),
  dimensions768ElapsedMs: real('dimensions_768_elapsed_ms').notNull(),
  dimensions256ElapsedMs: real('dimensions_256_elapsed_ms').notNull(),
  matryoshkaTop50Overlap: real('matryoshka_top50_overlap').notNull(),
  measuredAt: text('measured_at').notNull()
}, (table) => [check('recommendation_vector_benchmark_singleton', sql`${table.id} = 1`)]);

export const recommendationModelState = sqliteTable('recommendation_model_state', {
  id: integer('id').primaryKey(), modelVersion: integer('model_version').notNull().default(1),
  coefficientsJson: text('coefficients_json').notNull().default('{}'), trainingSamples: integer('training_samples').notNull().default(0),
  positiveSamples: integer('positive_samples').notNull().default(0), negativeSamples: integer('negative_samples').notNull().default(0),
  evaluationJson: text('evaluation_json').notNull().default('{}'), trainedAt: text('trained_at'), updatedAt: text('updated_at').notNull()
}, (table) => [check('recommendation_model_state_singleton', sql.raw('id = 1'))]);
export const recommendationModelEvaluations = sqliteTable('recommendation_model_evaluations', {
  id: text('id').primaryKey(), modelVersion: integer('model_version').notNull(), trainingSamples: integer('training_samples').notNull(),
  validationSamples: integer('validation_samples').notNull(), metricsJson: text('metrics_json').notNull(), createdAt: text('created_at').notNull()
}, (table) => [index('recommendation_model_evaluations_date_idx').on(table.createdAt)]);
export const recommendationCache = sqliteTable('recommendation_cache', {
  cacheKey: text('cache_key').primaryKey(), payloadJson: text('payload_json').notNull(), expiresAt: text('expires_at').notNull(), createdAt: text('created_at').notNull()
}, (table) => [index('recommendation_cache_expiry_idx').on(table.expiresAt)]);

export const jobCategories = sqliteTable('job_categories', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  color: text('color').notNull().default('#0D9488'),
  isBuiltin: integer('is_builtin', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('job_category_name_check', sql`length(${table.name}) between 1 and 60`),
  check('job_category_color_check', sql`length(${table.color}) = 7`),
  index('job_categories_name_idx').on(table.name)
]);

export const jobCategoryAssignments = sqliteTable('job_category_assignments', {
  id: text('id').primaryKey(),
  jobPostingId: text('job_posting_id').notNull().references(() => jobPostings.id, { onDelete: 'cascade' }),
  categoryId: text('category_id').notNull().references(() => jobCategories.id, { onDelete: 'cascade' }),
  source: text('source').notNull(),
  confidence: integer('confidence').notNull().default(100),
  createdAt: text('created_at').notNull()
}, (table) => [
  check('job_category_assignment_source_check', sql`${table.source} in ('system','user','plugin')`),
  check('job_category_assignment_confidence_check', sql`${table.confidence} between 0 and 100`),
  uniqueIndex('job_category_assignment_unique').on(table.jobPostingId, table.categoryId),
  index('job_category_assignments_category_idx').on(table.categoryId, table.jobPostingId),
  index('job_category_assignments_job_idx').on(table.jobPostingId, table.source)
]);

export const userPlugins = sqliteTable('user_plugins', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  version: text('version').notNull(),
  description: text('description').notNull().default(''),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
  rulesJson: text('rules_json').notNull().default('{}'),
  sourceCode: text('source_code').notNull().default(''),
  permissionsJson: text('permissions_json').notNull().default('[]'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('user_plugin_name_check', sql`length(${table.name}) between 1 and 80`),
  check('user_plugin_version_check', sql`length(${table.version}) between 1 and 32`),
  check('user_plugin_description_check', sql`length(${table.description}) <= 500`),
  index('user_plugins_enabled_idx').on(table.enabled, table.updatedAt)
]);

export const userPluginStorage = sqliteTable('user_plugin_storage', {
  pluginId: text('plugin_id').notNull().references(() => userPlugins.id, { onDelete: 'cascade' }),
  storageKey: text('storage_key').notNull(),
  valueJson: text('value_json').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  primaryKey({ columns: [table.pluginId, table.storageKey] }),
  check('user_plugin_storage_key_check', sql`length(${table.storageKey}) between 1 and 80`),
  check('user_plugin_storage_value_check', sql`length(${table.valueJson}) <= 16384`),
  index('user_plugin_storage_updated_idx').on(table.pluginId, table.updatedAt)
]);

export const localAiSettings = sqliteTable('local_ai_settings', {
  id: integer('id').primaryKey(),
  provider: text('provider').notNull().default('local'),
  providerApiBaseUrl: text('provider_api_base_url').notNull().default('https://api.openai.com/v1'),
  providerModel: text('provider_model'),
  providerApiKey: text('provider_api_key'),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
  modelId: text('model_id').notNull().default('qwen35-writing-4b'),
  customModelPath: text('custom_model_path'),
  customModelName: text('custom_model_name'),
  customModelSha256: text('custom_model_sha256'),
  runtimePath: text('runtime_path'),
  runtimeSha256: text('runtime_sha256'),
  performanceMode: text('performance_mode').notNull().default('low-memory'),
  contextTokens: integer('context_tokens').notNull().default(4096),
  threads: integer('threads'),
  gpuLayers: integer('gpu_layers').notNull().default(-1),
  maxMemoryPercent: integer('max_memory_percent').notNull().default(65),
  reasoningEffort: text('reasoning_effort').notNull().default('balanced'),
  maxOutputTokens: integer('max_output_tokens').notNull().default(4096),
  temperature: real('temperature').notNull().default(0.2),
  topP: real('top_p').notNull().default(0.9),
  repeatPenalty: real('repeat_penalty').notNull().default(1.05),
  includeJobDescription: integer('include_job_description', { mode: 'boolean' }).notNull().default(true),
  includeExperience: integer('include_experience', { mode: 'boolean' }).notNull().default(true),
  includeSkills: integer('include_skills', { mode: 'boolean' }).notNull().default(true),
  includeEducation: integer('include_education', { mode: 'boolean' }).notNull().default(true),
  includeCertifications: integer('include_certifications', { mode: 'boolean' }).notNull().default(true),
  includeProjects: integer('include_projects', { mode: 'boolean' }).notNull().default(true),
  includeVolunteerExperience: integer('include_volunteer_experience', { mode: 'boolean' }).notNull().default(true),
  includeAwards: integer('include_awards', { mode: 'boolean' }).notNull().default(true),
  includeLanguages: integer('include_languages', { mode: 'boolean' }).notNull().default(true),
  allowResumeSummaryEditing: integer('allow_resume_summary_editing', { mode: 'boolean' }).notNull().default(true),
  allowResumeExperienceEditing: integer('allow_resume_experience_editing', { mode: 'boolean' }).notNull().default(true),
  allowResumeSkillsEditing: integer('allow_resume_skills_editing', { mode: 'boolean' }).notNull().default(true),
  allowCoverLetterEditing: integer('allow_cover_letter_editing', { mode: 'boolean' }).notNull().default(true),
  abliteratedSearchEnabled: integer('abliterated_search_enabled', { mode: 'boolean' }).notNull().default(false),
  searchEnabled: integer('search_enabled', { mode: 'boolean' }).notNull().default(false),
  searchEndpoint: text('search_endpoint').notNull().default('http://127.0.0.1:8080'),
  setupCompletedAt: text('setup_completed_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('local_ai_settings_singleton', sql`${table.id} = 1`),
  check('local_ai_provider_check', sql`${table.provider} in ('local','openai')`),
  check('local_ai_performance_check', sql`${table.performanceMode} in ('low-memory','balanced','full-power')`),
  check('local_ai_context_check', sql`${table.contextTokens} in (2048,4096,8192,16384,32768)`),
  check('local_ai_gpu_layers_check', sql`${table.gpuLayers} between -1 and 999`),
  check('local_ai_memory_check', sql`${table.maxMemoryPercent} between 25 and 90`),
  check('local_ai_reasoning_check', sql`${table.reasoningEffort} in ('quick','balanced','deep')`),
  check('local_ai_output_tokens_check', sql`${table.maxOutputTokens} in (1024,2048,4096,8192,12000)`),
  check('local_ai_temperature_check', sql`${table.temperature} between 0 and 1`),
  check('local_ai_top_p_check', sql`${table.topP} between 0.1 and 1`),
  check('local_ai_repeat_penalty_check', sql`${table.repeatPenalty} between 1 and 1.5`)
]);


export const clusterNodes = sqliteTable('cluster_nodes', {
  nodeId: text('node_id').primaryKey(),
  nodeUrl: text('node_url').notNull(),
  capacity: integer('capacity').notNull().default(1),
  lastHeartbeatAt: text('last_heartbeat_at').notNull(),
  healthStatus: text('health_status').notNull().default('active'),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('cluster_node_capacity_check', sql`${table.capacity} between 1 and 100`),
  check('cluster_node_health_check', sql`${table.healthStatus} in ('active','stale')`),
  index('cluster_node_heartbeat_idx').on(table.lastHeartbeatAt, table.healthStatus)
]);

export const clusterNodeSources = sqliteTable('cluster_node_sources', {
  nodeId: text('node_id').notNull().references(() => clusterNodes.nodeId, { onDelete: 'cascade' }),
  sourceKey: text('source_key').notNull(),
  sourceKind: text('source_kind').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  primaryKey({ columns: [table.nodeId, table.sourceKey] }),
  index('cluster_node_sources_lookup_idx').on(table.sourceKey, table.enabled, table.nodeId)
]);

export const clusterSourceAssignments = sqliteTable('cluster_source_assignments', {
  sourceKey: text('source_key').primaryKey(),
  ownerNodeId: text('owner_node_id').notNull().references(() => clusterNodes.nodeId, { onDelete: 'restrict' }),
  generation: integer('generation').notNull().default(1),
  updatedAt: text('updated_at').notNull()
}, (table) => [check('cluster_source_assignment_generation_check', sql`${table.generation} > 0`)]);

export const clusterSourceLeases = sqliteTable('cluster_source_leases', {
  sourceKey: text('source_key').primaryKey().references(() => clusterSourceAssignments.sourceKey, { onDelete: 'cascade' }),
  nodeId: text('node_id').notNull().references(() => clusterNodes.nodeId, { onDelete: 'cascade' }),
  workerId: text('worker_id').notNull(),
  leaseToken: text('lease_token').notNull(),
  generation: integer('generation').notNull(),
  expiresAt: text('expires_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, (table) => [
  check('cluster_source_lease_generation_check', sql`${table.generation} > 0`),
  index('cluster_source_leases_expiry_idx').on(table.expiresAt)
]);

export const federatedJobRecords = sqliteTable('federated_job_records', {
  originNodeId: text('origin_node_id').notNull(),
  remoteJobId: text('remote_job_id').notNull(),
  jobPostingId: text('job_posting_id').notNull().references(() => jobPostings.id, { onDelete: 'cascade' }),
  sourceUrl: text('source_url'),
  applyUrl: text('apply_url'),
  sourceNames: text('source_names').notNull().default(''),
  lastSyncedAt: text('last_synced_at').notNull()
}, (table) => [
  primaryKey({ columns: [table.originNodeId, table.remoteJobId] }),
  index('federated_job_records_posting_idx').on(table.jobPostingId, table.lastSyncedAt),
  index('federated_job_records_posting_recent_idx').on(table.jobPostingId, desc(table.lastSyncedAt), table.originNodeId, table.remoteJobId),
  index('federated_job_records_synced_idx').on(table.lastSyncedAt)
]);


export const federatedJobTombstones = sqliteTable('federated_job_tombstones', {
  originNodeId: text('origin_node_id').notNull(),
  remoteJobId: text('remote_job_id').notNull(),
  removedAt: text('removed_at').notNull(),
  expiresAt: text('expires_at').notNull()
}, (table) => [
  primaryKey({ columns: [table.originNodeId, table.remoteJobId] }),
  check('federated_job_tombstone_expiry_check', sql`${table.expiresAt} > ${table.removedAt}`),
  index('federated_job_tombstones_expiry_idx').on(table.expiresAt)
]);

export const federatedJobSources = sqliteTable('federated_job_sources', {
  originNodeId: text('origin_node_id').notNull(),
  remoteJobId: text('remote_job_id').notNull(),
  sourceKey: text('source_key').notNull()
}, (table) => [
  primaryKey({ columns: [table.originNodeId, table.remoteJobId, table.sourceKey] }),
  foreignKey({
    name: 'federated_job_sources_record_fk',
    columns: [table.originNodeId, table.remoteJobId],
    foreignColumns: [federatedJobRecords.originNodeId, federatedJobRecords.remoteJobId]
  }).onDelete('cascade'),
  check('federated_job_source_key_check', sql`length(${table.sourceKey}) = 64`),
  index('federated_job_sources_key_idx').on(table.originNodeId, table.sourceKey, table.remoteJobId)
]);

export const federatedSourceTombstones = sqliteTable('federated_source_tombstones', {
  originNodeId: text('origin_node_id').notNull(),
  sourceKey: text('source_key').notNull(),
  removedAt: text('removed_at').notNull(),
  expiresAt: text('expires_at').notNull()
}, (table) => [
  primaryKey({ columns: [table.originNodeId, table.sourceKey] }),
  check('federated_source_tombstone_node_check', sql`length(${table.originNodeId}) between 1 and 64`),
  check('federated_source_tombstone_key_check', sql`length(${table.sourceKey}) = 64`),
  check('federated_source_tombstone_expiry_check', sql`${table.expiresAt} > ${table.removedAt}`),
  index('federated_source_tombstones_expiry_idx').on(table.expiresAt)
]);

export const databaseKeyMetadata = sqliteTable('database_key_metadata', {
  id: integer('id').primaryKey(),
  keyVersion: integer('key_version').notNull(),
  cipher: text('cipher').notNull(),
  createdAt: text('created_at').notNull()
}, (table) => [
  check('database_key_metadata_singleton_check', sql`${table.id} = 1`),
  check('database_key_metadata_version_check', sql`${table.keyVersion} > 0`),
  check('database_key_metadata_cipher_check', sql`${table.cipher} = 'sqlcipher-4'`)
]);

export const clusterRequestNonces = sqliteTable('cluster_request_nonces', {
  nonce: text('nonce').primaryKey(),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull()
}, (table) => [index('cluster_request_nonces_expiry_idx').on(table.expiresAt)]);

export const diagnosticEvents = sqliteTable('diagnostic_events', {
  id: integer('id').primaryKey(),
  occurredAt: text('occurred_at').notNull(),
  level: text('level').notNull(),
  scope: text('scope').notNull(),
  event: text('event').notNull(),
  message: text('message').notNull().default(''),
  stack: text('stack'),
  detailsJson: text('details_json').notNull().default('{}'),
  traceId: text('trace_id'),
  requestId: text('request_id'),
  durationMs: integer('duration_ms')
}, (table) => [
  check('diagnostic_event_level_check', sql`${table.level} in ('debug','info','warn','error','fatal')`),
  index('diagnostic_events_occurred_idx').on(table.occurredAt, table.id),
  index('diagnostic_events_scope_idx').on(table.scope, table.occurredAt, table.id),
  index('diagnostic_events_trace_idx').on(table.traceId)
]);
export const schema = { diagnosticEvents, owners, sessions, browserExtensionConnections, preferences, laborMarketCache, currencyRates, searchPresets, searchActivity, analyticsEvents, recommendationEvents, recommendationSessions, recommendationOutcomes, recommendationSignalState, recommendationTasks, recommendationJobQuality, onetOccupations, onetOccupationEvidence, onetEducationCategories, onetWorkContextCategories, onetJobTitles, onetRelatedOccupations, onetCareerInterests, onetOccupationTasks, onetWorkValues, onetOccupationTransferableSkills, onetOccupationSoftwareSkills, careerAssessments, careerLearningResources, careerLearningRecommendationPreferences, careerWorkspaces, achievementLibrary, comingUpItems, networkingContacts, networkingInteractions, calendarFeedTokens, workspacePersonalizationProfiles, workspaceSyncImports, workspaceSyncProfileDeletions, recommendationJobEmbeddings, recommendationProfileEmbeddings, recommendationProfileEntryEmbeddings, recommendationRequirementEmbeddings, recommendationVectorBenchmarks, localAiRuntimeBenchmarks, recommendationModelState, recommendationModelEvaluations, recommendationCache, jobCategories, jobCategoryAssignments, userPlugins, userPluginStorage, localAiSettings, notifications, applicationPlatforms, connectedAccounts, credentialProviderLinks, vaultConfig, vaultCredentials, vaultUnlockAttempts, browserProfiles, browserAssistanceSessions, applicationAdapters, applicationSessions, applicationSessionItems, applicationSubmissionRuns, applicationSubmissionEmailEvidence, applicationAnswerDrafts, applicationAnswerLibrary, sourceConfigurations, sourceRequestEvents, sourceCrawlState, sourceCrawlCheckpointJobs, sourceCrawlControl, customBoards, employerBoardDiscoveries, customFeeds, customFeedHealthEvents, jobPostings, jobPostingDedupSignatures, jobPostingAvailability, jobSourceRecords, customFeedJobRecords, jobMatches, jobDispositions, applications, applicationStatusEvents, searchRuns, sourceHealthEvents, auditEvents, loginAttempts, scheduledTasks, workerHeartbeats, clusterNodes, clusterNodeSources, clusterSourceAssignments, clusterSourceLeases, clusterRequestNonces, federatedJobRecords, federatedJobTombstones, federatedJobSources, federatedSourceTombstones, databaseKeyMetadata, resumeDocuments, resumeProfiles, resumeProfileEntries, resumeProfileSkillAssessments, resumeProfileSkillEvidence, resumeTailorings, coverLetters, resumeTailoringRevisions, coverLetterRevisions, resumeTailoringCache, resumeEvidenceSnippets, aiConsentEvents };
