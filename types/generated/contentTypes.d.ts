import type { Schema, Struct } from '@strapi/strapi';

export interface AdminApiToken extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_api_tokens';
  info: {
    description: '';
    displayName: 'Api Token';
    name: 'Api Token';
    pluralName: 'api-tokens';
    singularName: 'api-token';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    accessKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    adminPermissions: Schema.Attribute.Relation<'oneToMany', 'admin::permission'>;
    adminUserOwner: Schema.Attribute.Relation<'manyToOne', 'admin::user'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    description: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }> &
      Schema.Attribute.DefaultTo<''>;
    encryptedKey: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    expiresAt: Schema.Attribute.DateTime;
    kind: Schema.Attribute.Enumeration<['content-api', 'admin']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'content-api'>;
    lastUsedAt: Schema.Attribute.DateTime;
    lifespan: Schema.Attribute.BigInteger;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::api-token'> & Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    permissions: Schema.Attribute.Relation<'oneToMany', 'admin::api-token-permission'>;
    publishedAt: Schema.Attribute.DateTime;
    type: Schema.Attribute.Enumeration<['read-only', 'full-access', 'custom']> &
      Schema.Attribute.DefaultTo<'read-only'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface AdminApiTokenPermission extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_api_token_permissions';
  info: {
    description: '';
    displayName: 'API Token Permission';
    name: 'API Token Permission';
    pluralName: 'api-token-permissions';
    singularName: 'api-token-permission';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    action: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::api-token-permission'> &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    token: Schema.Attribute.Relation<'manyToOne', 'admin::api-token'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface AdminPermission extends Struct.CollectionTypeSchema {
  collectionName: 'admin_permissions';
  info: {
    description: '';
    displayName: 'Permission';
    name: 'Permission';
    pluralName: 'permissions';
    singularName: 'permission';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    action: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    actionParameters: Schema.Attribute.JSON & Schema.Attribute.DefaultTo<{}>;
    apiToken: Schema.Attribute.Relation<'manyToOne', 'admin::api-token'>;
    conditions: Schema.Attribute.JSON & Schema.Attribute.DefaultTo<[]>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::permission'> & Schema.Attribute.Private;
    properties: Schema.Attribute.JSON & Schema.Attribute.DefaultTo<{}>;
    publishedAt: Schema.Attribute.DateTime;
    role: Schema.Attribute.Relation<'manyToOne', 'admin::role'>;
    subject: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface AdminRole extends Struct.CollectionTypeSchema {
  collectionName: 'admin_roles';
  info: {
    description: '';
    displayName: 'Role';
    name: 'Role';
    pluralName: 'roles';
    singularName: 'role';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    code: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    description: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::role'> & Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    permissions: Schema.Attribute.Relation<'oneToMany', 'admin::permission'>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    users: Schema.Attribute.Relation<'manyToMany', 'admin::user'>;
  };
}

export interface AdminSession extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_sessions';
  info: {
    description: 'Session Manager storage';
    displayName: 'Session';
    name: 'Session';
    pluralName: 'sessions';
    singularName: 'session';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
    i18n: {
      localized: false;
    };
  };
  attributes: {
    absoluteExpiresAt: Schema.Attribute.DateTime & Schema.Attribute.Private;
    childId: Schema.Attribute.String & Schema.Attribute.Private;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    deviceId: Schema.Attribute.String & Schema.Attribute.Required & Schema.Attribute.Private;
    expiresAt: Schema.Attribute.DateTime & Schema.Attribute.Required & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::session'> & Schema.Attribute.Private;
    metadata: Schema.Attribute.JSON & Schema.Attribute.Private;
    origin: Schema.Attribute.String & Schema.Attribute.Required & Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    sessionId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    status: Schema.Attribute.String & Schema.Attribute.Private;
    type: Schema.Attribute.String & Schema.Attribute.Private;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    userId: Schema.Attribute.String & Schema.Attribute.Required & Schema.Attribute.Private;
  };
}

export interface AdminTransferToken extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_transfer_tokens';
  info: {
    description: '';
    displayName: 'Transfer Token';
    name: 'Transfer Token';
    pluralName: 'transfer-tokens';
    singularName: 'transfer-token';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    accessKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    description: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }> &
      Schema.Attribute.DefaultTo<''>;
    expiresAt: Schema.Attribute.DateTime;
    lastUsedAt: Schema.Attribute.DateTime;
    lifespan: Schema.Attribute.BigInteger;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::transfer-token'> & Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    permissions: Schema.Attribute.Relation<'oneToMany', 'admin::transfer-token-permission'>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface AdminTransferTokenPermission extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_transfer_token_permissions';
  info: {
    description: '';
    displayName: 'Transfer Token Permission';
    name: 'Transfer Token Permission';
    pluralName: 'transfer-token-permissions';
    singularName: 'transfer-token-permission';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    action: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::transfer-token-permission'> &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    token: Schema.Attribute.Relation<'manyToOne', 'admin::transfer-token'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface AdminUser extends Struct.CollectionTypeSchema {
  collectionName: 'admin_users';
  info: {
    description: '';
    displayName: 'User';
    name: 'User';
    pluralName: 'users';
    singularName: 'user';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    apiTokens: Schema.Attribute.Relation<'oneToMany', 'admin::api-token'> & Schema.Attribute.Private;
    blocked: Schema.Attribute.Boolean & Schema.Attribute.Private & Schema.Attribute.DefaultTo<false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    email: Schema.Attribute.Email &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 6;
      }>;
    firstname: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    isActive: Schema.Attribute.Boolean & Schema.Attribute.Private & Schema.Attribute.DefaultTo<false>;
    lastname: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::user'> & Schema.Attribute.Private;
    password: Schema.Attribute.Password &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 6;
      }>;
    preferedLanguage: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    registrationToken: Schema.Attribute.String & Schema.Attribute.Private;
    resetPasswordToken: Schema.Attribute.String & Schema.Attribute.Private;
    resetPasswordTokenExpiresAt: Schema.Attribute.DateTime & Schema.Attribute.Private;
    roles: Schema.Attribute.Relation<'manyToMany', 'admin::role'> & Schema.Attribute.Private;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    username: Schema.Attribute.String;
  };
}

export interface ApiActivityTypeActivityType extends Struct.CollectionTypeSchema {
  collectionName: 'activity_types';
  info: {
    displayName: 'Activity Types';
    pluralName: 'activity-types';
    singularName: 'activity-type';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    global: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::activity-type.activity-type'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    project: Schema.Attribute.Relation<'manyToOne', 'api::project.project'>;
    projects: Schema.Attribute.Relation<'manyToMany', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiActivityActivity extends Struct.CollectionTypeSchema {
  collectionName: 'activities';
  info: {
    displayName: 'Activities';
    pluralName: 'activities';
    singularName: 'activity';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    activity_type: Schema.Attribute.Relation<'oneToOne', 'api::activity-type.activity-type'>;
    cost_by_hour: Schema.Attribute.Decimal;
    created_by_user_id: Schema.Attribute.Integer & Schema.Attribute.Private;
    created_by_username: Schema.Attribute.String & Schema.Attribute.Private;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    date: Schema.Attribute.Date;
    dedication_type: Schema.Attribute.Relation<'oneToOne', 'api::dedication-type.dedication-type'>;
    description: Schema.Attribute.String;
    hours: Schema.Attribute.Decimal;
    invoice_hours_price: Schema.Attribute.Decimal;
    invoiced: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::activity.activity'> &
      Schema.Attribute.Private;
    project: Schema.Attribute.Relation<'manyToOne', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    task: Schema.Attribute.Relation<'oneToOne', 'api::task.task'>;
    uid_ical: Schema.Attribute.String;
    updated_by_user_id: Schema.Attribute.Integer & Schema.Attribute.Private;
    updated_by_username: Schema.Attribute.String & Schema.Attribute.Private;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    users_permissions_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
  };
}

export interface ApiAutoInvoicingRunAutoInvoicingRun extends Struct.CollectionTypeSchema {
  collectionName: 'auto_invoicing_runs';
  info: {
    displayName: 'AutoInvoicingRun';
    pluralName: 'auto-invoicing-runs';
    singularName: 'auto-invoicing-run';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    finished_at: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::auto-invoicing-run.auto-invoicing-run'> &
      Schema.Attribute.Private;
    month: Schema.Attribute.String & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    report: Schema.Attribute.JSON;
    started_at: Schema.Attribute.DateTime;
    status: Schema.Attribute.Enumeration<['running', 'done', 'partial', 'failed']>;
    trigger: Schema.Attribute.Enumeration<['cron', 'manual']>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    user: Schema.Attribute.Relation<'manyToOne', 'plugin::users-permissions.user'>;
  };
}

export interface ApiBankAccountBankAccount extends Struct.CollectionTypeSchema {
  collectionName: 'bank_accounts';
  info: {
    displayName: 'Bank Accounts';
    pluralName: 'bank-accounts';
    singularName: 'bank-account';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    iban: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::bank-account.bank-account'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiBankImportBankImport extends Struct.CollectionTypeSchema {
  collectionName: 'bank_imports';
  info: {
    description: 'An uploaded Norma 43 statement (issues/413)';
    displayName: 'Bank Import';
    pluralName: 'bank-imports';
    singularName: 'bank-import';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    bank_account: Schema.Attribute.Relation<'manyToOne', 'api::bank-account.bank-account'>;
    closing_balance: Schema.Attribute.Decimal;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    date_from: Schema.Attribute.Date;
    date_to: Schema.Attribute.Date;
    file_name: Schema.Attribute.String;
    imported_by: Schema.Attribute.Relation<'manyToOne', 'plugin::users-permissions.user'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::bank-import.bank-import'> &
      Schema.Attribute.Private;
    movements: Schema.Attribute.Relation<'oneToMany', 'api::bank-movement.bank-movement'>;
    movements_auto: Schema.Attribute.Integer;
    movements_duplicate: Schema.Attribute.Integer;
    movements_new: Schema.Attribute.Integer;
    opening_balance: Schema.Attribute.Decimal;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiBankMovementBankMovement extends Struct.CollectionTypeSchema {
  collectionName: 'bank_movements';
  info: {
    description: 'A movement of a bank statement, reconciled with Tresoreria (issues/413)';
    displayName: 'Bank Movement';
    pluralName: 'bank-movements';
    singularName: 'bank-movement';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    amount: Schema.Attribute.Decimal & Schema.Attribute.Required;
    auto: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    bank_account: Schema.Attribute.Relation<'manyToOne', 'api::bank-account.bank-account'>;
    bank_import: Schema.Attribute.Relation<'manyToOne', 'api::bank-import.bank-import'>;
    common_concept: Schema.Attribute.String;
    concept: Schema.Attribute.Text;
    created_records: Schema.Attribute.JSON;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    date: Schema.Attribute.Date & Schema.Attribute.Required;
    document: Schema.Attribute.String;
    hash: Schema.Attribute.String & Schema.Attribute.Unique;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::bank-movement.bank-movement'> &
      Schema.Attribute.Private;
    match_kind: Schema.Attribute.Enumeration<['lines', 'annotation', 'expense', 'transfer']>;
    matched_at: Schema.Attribute.DateTime;
    matched_by: Schema.Attribute.Relation<'manyToOne', 'plugin::users-permissions.user'>;
    publishedAt: Schema.Attribute.DateTime;
    reference: Schema.Attribute.String;
    rule: Schema.Attribute.Relation<'manyToOne', 'api::bank-rule.bank-rule'>;
    status: Schema.Attribute.Enumeration<['pending', 'matched', 'ignored']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'pending'>;
    transfer_movement: Schema.Attribute.Relation<'manyToOne', 'api::bank-movement.bank-movement'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    validations: Schema.Attribute.Relation<'oneToMany', 'api::treasury-validation.treasury-validation'>;
    value_date: Schema.Attribute.Date;
  };
}

export interface ApiBankRuleBankRule extends Struct.CollectionTypeSchema {
  collectionName: 'bank_rules';
  info: {
    description: 'What to do with bank movements without a document (issues/413)';
    displayName: 'Bank Rule';
    pluralName: 'bank-rules';
    singularName: 'bank-rule';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    action: Schema.Attribute.Enumeration<['annotation', 'expense', 'ignore']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'annotation'>;
    active: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    bank_account: Schema.Attribute.Relation<'manyToOne', 'api::bank-account.bank-account'>;
    contact: Schema.Attribute.Relation<'manyToOne', 'api::contact.contact'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    direction: Schema.Attribute.Enumeration<['any', 'in', 'out']> & Schema.Attribute.DefaultTo<'any'>;
    document_type: Schema.Attribute.Relation<'manyToOne', 'api::document-type.document-type'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::bank-rule.bank-rule'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    pattern: Schema.Attribute.String & Schema.Attribute.Required;
    project: Schema.Attribute.Relation<'manyToOne', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiCityRouteCityRoute extends Struct.CollectionTypeSchema {
  collectionName: 'city_routes';
  info: {
    displayName: 'CityRoute';
    pluralName: 'city-routes';
    singularName: 'city-route';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    city: Schema.Attribute.Relation<'oneToOne', 'api::city.city'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::city-route.city-route'> &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    route: Schema.Attribute.Relation<'oneToOne', 'api::route.route'>;
    time_from: Schema.Attribute.Time;
    time_from_2: Schema.Attribute.Time;
    time_to: Schema.Attribute.Time;
    time_to_2: Schema.Attribute.Time;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiCityCity extends Struct.CollectionTypeSchema {
  collectionName: 'cities';
  info: {
    displayName: 'City';
    pluralName: 'cities';
    singularName: 'city';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::city.city'> & Schema.Attribute.Private;
    municipality_code: Schema.Attribute.String;
    name: Schema.Attribute.String & Schema.Attribute.Required & Schema.Attribute.Unique;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiCommercialImpulseCommercialImpulse extends Struct.SingleTypeSchema {
  collectionName: 'commercial_impulses';
  info: {
    description: "\u00ABImpuls comercialitzaci\u00F3\u00BB (issues/489): period, recurrence thresholds and each member's access and filters";
    displayName: 'CommercialImpulse';
    pluralName: 'commercial-impulses';
    singularName: 'commercial-impulse';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    fortnightly_pct: Schema.Attribute.Decimal & Schema.Attribute.DefaultTo<40>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::commercial-impulse.commercial-impulse'> &
      Schema.Attribute.Private;
    members: Schema.Attribute.JSON;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    weekly_pct: Schema.Attribute.Decimal & Schema.Attribute.DefaultTo<75>;
    weeks: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<13>;
  };
}

export interface ApiConfigConfig extends Struct.SingleTypeSchema {
  collectionName: 'configs';
  info: {
    displayName: 'config';
    pluralName: 'config-setting';
    singularName: 'config';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    front_url: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::config.config'> & Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiContactTypeContactType extends Struct.CollectionTypeSchema {
  collectionName: 'contact_types';
  info: {
    displayName: 'Contact Type';
    pluralName: 'contact-types';
    singularName: 'contact-type';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::contact-type.contact-type'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiContactContact extends Struct.CollectionTypeSchema {
  collectionName: 'contacts';
  info: {
    displayName: 'Contacts';
    pluralName: 'contacts';
    singularName: 'contact';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    address: Schema.Attribute.String;
    capital_contributions: Schema.Attribute.Component<'partners.capital-contribution', true>;
    city: Schema.Attribute.String;
    collection_points: Schema.Attribute.Relation<'oneToMany', 'api::contact.contact'>;
    contact_email: Schema.Attribute.Email;
    contact_person: Schema.Attribute.String;
    contact_phone: Schema.Attribute.String;
    contact_types: Schema.Attribute.Relation<'oneToMany', 'api::contact-type.contact-type'>;
    country: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    documents: Schema.Attribute.Media<'images' | 'files' | 'videos' | 'audios', true>;
    email: Schema.Attribute.Email;
    externalId: Schema.Attribute.String;
    externalId2: Schema.Attribute.String;
    face: Schema.Attribute.Boolean;
    face_dir3_oc: Schema.Attribute.String;
    face_dir3_og: Schema.Attribute.String;
    face_dir3_ut: Schema.Attribute.String;
    followup_date: Schema.Attribute.Date;
    is_client: Schema.Attribute.Boolean;
    is_provider: Schema.Attribute.Boolean;
    join_date: Schema.Attribute.Date;
    leave_date: Schema.Attribute.Date;
    legal_form: Schema.Attribute.Relation<'oneToOne', 'api::legal-form.legal-form'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::contact.contact'> & Schema.Attribute.Private;
    multidelivery: Schema.Attribute.Boolean;
    multiowner: Schema.Attribute.Boolean;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    nif: Schema.Attribute.String;
    notes: Schema.Attribute.Text;
    notes_delivery: Schema.Attribute.Text;
    owner: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    partner_amount: Schema.Attribute.Decimal;
    partner_amount_date: Schema.Attribute.Date;
    phone: Schema.Attribute.String;
    pickup_discount: Schema.Attribute.Decimal;
    pickup_point: Schema.Attribute.Boolean;
    postcode: Schema.Attribute.String;
    privacy_accepted: Schema.Attribute.Boolean;
    projectes: Schema.Attribute.Relation<'manyToMany', 'api::project.project'>;
    projects: Schema.Attribute.Relation<'manyToMany', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    sector: Schema.Attribute.Relation<'oneToOne', 'api::sector.sector'>;
    state: Schema.Attribute.String;
    time_slot_1_end: Schema.Attribute.Decimal;
    time_slot_1_ini: Schema.Attribute.Decimal;
    time_slot_2_end: Schema.Attribute.Decimal;
    time_slot_2_ini: Schema.Attribute.Decimal;
    trade_name: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    users_permissions_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    website: Schema.Attribute.String;
  };
}

export interface ApiDailyDedicationDailyDedication extends Struct.CollectionTypeSchema {
  collectionName: 'daily_dedications';
  info: {
    displayName: 'Calendars';
    pluralName: 'daily-dedications';
    singularName: 'daily-dedication';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    costByHour: Schema.Attribute.Decimal;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    flexible_amount: Schema.Attribute.Decimal;
    from: Schema.Attribute.Date;
    full_time_hours: Schema.Attribute.Decimal;
    hours: Schema.Attribute.Decimal;
    hoursperday: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::daily-dedication.daily-dedication'> &
      Schema.Attribute.Private;
    monthly_salary: Schema.Attribute.Decimal;
    payments: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          max: 14;
          min: 12;
        },
        number
      >;
    pct_flexible_exempt: Schema.Attribute.Decimal;
    pct_irpf: Schema.Attribute.Decimal;
    pct_other: Schema.Attribute.Decimal;
    pct_quota: Schema.Attribute.Decimal;
    publishedAt: Schema.Attribute.DateTime;
    quota: Schema.Attribute.Decimal;
    remuneration: Schema.Attribute.Enumeration<['ordinaria', 'flexible']>;
    scheme: Schema.Attribute.Enumeration<['autonoma', 'general']>;
    to: Schema.Attribute.Date;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    users_permissions_user: Schema.Attribute.Relation<'manyToOne', 'plugin::users-permissions.user'>;
    work_schedule: Schema.Attribute.Relation<'manyToOne', 'api::work-schedule.work-schedule'>;
  };
}

export interface ApiDedicationTypeDedicationType extends Struct.CollectionTypeSchema {
  collectionName: 'dedication_types';
  info: {
    displayName: 'Dedication Types';
    pluralName: 'dedication-types';
    singularName: 'dedication-type';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::dedication-type.dedication-type'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required & Schema.Attribute.Unique;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiDeliveryPointRequestDeliveryPointRequest extends Struct.CollectionTypeSchema {
  collectionName: 'delivery_point_requests';
  info: {
    displayName: 'DeliveryPointRequest';
    pluralName: 'delivery-point-requests';
    singularName: 'delivery-point-request';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    address: Schema.Attribute.String & Schema.Attribute.Required;
    answer: Schema.Attribute.Text;
    answered: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    answered_date: Schema.Attribute.DateTime;
    answered_user: Schema.Attribute.Relation<'manyToOne', 'plugin::users-permissions.user'>;
    archived: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    city: Schema.Attribute.String & Schema.Attribute.Required;
    contact: Schema.Attribute.Relation<'manyToOne', 'api::contact.contact'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    estimated_weight: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::delivery-point-request.delivery-point-request'
    > &
      Schema.Attribute.Private;
    notes: Schema.Attribute.Text;
    publishedAt: Schema.Attribute.DateTime;
    schedule: Schema.Attribute.Text & Schema.Attribute.Required;
    status: Schema.Attribute.Enumeration<['approved', 'rejected']>;
    trade_name: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    user: Schema.Attribute.Relation<'manyToOne', 'plugin::users-permissions.user'>;
  };
}

export interface ApiDeliveryTypeDeliveryType extends Struct.CollectionTypeSchema {
  collectionName: 'delivery_types';
  info: {
    displayName: 'DeliveryType';
    pluralName: 'delivery-types';
    singularName: 'delivery-type';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::delivery-type.delivery-type'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    refrigerated: Schema.Attribute.Boolean;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiDietDiet extends Struct.CollectionTypeSchema {
  collectionName: 'diets';
  info: {
    displayName: 'Diets';
    pluralName: 'diets';
    singularName: 'diet';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    code: Schema.Attribute.String;
    comments: Schema.Attribute.RichText;
    contact: Schema.Attribute.Relation<'oneToOne', 'api::contact.contact'>;
    contact_invoice_number: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    documents: Schema.Attribute.Media<'images' | 'files' | 'videos', true>;
    emitted: Schema.Attribute.Date;
    lines: Schema.Attribute.Component<'invoice-line.ticket-line', true>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::diet.diet'> & Schema.Attribute.Private;
    number: Schema.Attribute.Integer;
    paid: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    paid_date: Schema.Attribute.Date;
    paybefore: Schema.Attribute.Date;
    payment_method: Schema.Attribute.Relation<'oneToOne', 'api::payment-method.payment-method'>;
    project: Schema.Attribute.Relation<'manyToOne', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    sent: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    sent_date: Schema.Attribute.Date;
    serial: Schema.Attribute.Relation<'oneToOne', 'api::serie.serie'>;
    total: Schema.Attribute.Decimal;
    total_base: Schema.Attribute.Decimal;
    total_irpf: Schema.Attribute.Decimal;
    total_vat: Schema.Attribute.Decimal;
    updatable: Schema.Attribute.Boolean;
    updatable_admin: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    users_permissions_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
  };
}

export interface ApiDocumentChangeLogDocumentChangeLog extends Struct.CollectionTypeSchema {
  collectionName: 'document_change_logs';
  info: {
    description: "Who changed what on an emitted/received invoice (issues/001), an order (issues/119), a received income/expense or a quote (issues/161), and when; also an emitted invoice's emails, VeriFactu and FACe statuses. Written by services/change-log.js only.";
    displayName: 'Document Change Log';
    pluralName: 'document-change-logs';
    singularName: 'document-change-log';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    action: Schema.Attribute.Enumeration<['create', 'update', 'delete', 'email', 'verifactu', 'face']> &
      Schema.Attribute.Required;
    changes: Schema.Attribute.JSON;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    details: Schema.Attribute.JSON;
    document_code: Schema.Attribute.String;
    entity: Schema.Attribute.String & Schema.Attribute.Required;
    entity_id: Schema.Attribute.Integer;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::document-change-log.document-change-log'> &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    snapshot: Schema.Attribute.JSON;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    user_id: Schema.Attribute.Integer;
    username: Schema.Attribute.String;
  };
}

export interface ApiDocumentTypeDocumentType extends Struct.CollectionTypeSchema {
  collectionName: 'document_types';
  info: {
    displayName: 'Document Types';
    pluralName: 'document-types';
    singularName: 'document-type';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::document-type.document-type'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    trashed: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    type: Schema.Attribute.Enumeration<['income', 'expense']>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiEmittedGrantEmittedGrant extends Struct.CollectionTypeSchema {
  collectionName: 'emitted_grants';
  info: {
    displayName: 'Emitted Grants';
    pluralName: 'emitted-grants';
    singularName: 'emitted-grant';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    code: Schema.Attribute.String;
    comments: Schema.Attribute.RichText;
    comments_internal: Schema.Attribute.RichText;
    contact: Schema.Attribute.Relation<'oneToOne', 'api::contact.contact'>;
    contact_grant_number: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    documents: Schema.Attribute.Media<'images' | 'files' | 'videos', true>;
    emitted: Schema.Attribute.Date;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::emitted-grant.emitted-grant'> &
      Schema.Attribute.Private;
    number: Schema.Attribute.Integer;
    paid: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    paid_date: Schema.Attribute.Date;
    payment_method: Schema.Attribute.Relation<'oneToOne', 'api::payment-method.payment-method'>;
    project: Schema.Attribute.Relation<'manyToOne', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    serial: Schema.Attribute.Relation<'oneToOne', 'api::serie.serie'>;
    total: Schema.Attribute.Decimal;
    total_base: Schema.Attribute.Decimal;
    total_irpf: Schema.Attribute.Decimal;
    total_vat: Schema.Attribute.Decimal;
    updatable: Schema.Attribute.Boolean;
    updatable_admin: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiEmittedInvoiceEmittedInvoice extends Struct.CollectionTypeSchema {
  collectionName: 'emitted_invoices';
  info: {
    displayName: 'Emitted Invoices';
    pluralName: 'emitted-invoices';
    singularName: 'emitted-invoice';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    bank_account: Schema.Attribute.Relation<'oneToOne', 'api::bank-account.bank-account'>;
    code: Schema.Attribute.String;
    comments: Schema.Attribute.RichText;
    comments_internal: Schema.Attribute.RichText;
    concept: Schema.Attribute.String;
    contact: Schema.Attribute.Relation<'oneToOne', 'api::contact.contact'>;
    contact_info: Schema.Attribute.Component<'contact.contact-data', false>;
    contact_invoice_number: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    deductible_vat_pct: Schema.Attribute.Decimal;
    document_concept: Schema.Attribute.String;
    documents: Schema.Attribute.Media<'images' | 'files' | 'videos', true>;
    emitted: Schema.Attribute.Date;
    estimated_payment: Schema.Attribute.Date;
    face: Schema.Attribute.Boolean;
    lines: Schema.Attribute.Component<'invoice-line.invoice-line', true>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::emitted-invoice.emitted-invoice'> &
      Schema.Attribute.Private;
    number: Schema.Attribute.Integer;
    paid: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    paid_date: Schema.Attribute.Date;
    partial_payments: Schema.Attribute.JSON;
    paybefore: Schema.Attribute.Date;
    payment_method: Schema.Attribute.Relation<'oneToOne', 'api::payment-method.payment-method'>;
    pdf: Schema.Attribute.String;
    project: Schema.Attribute.Relation<'manyToOne', 'api::project.project'>;
    projects: Schema.Attribute.Relation<'manyToMany', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    qr: Schema.Attribute.Text;
    rectification_method_code: Schema.Attribute.String & Schema.Attribute.DefaultTo<'01'>;
    rectification_reason: Schema.Attribute.Text;
    rectification_reason_code: Schema.Attribute.String;
    rectified_invoice: Schema.Attribute.Relation<'oneToOne', 'api::emitted-invoice.emitted-invoice'>;
    sent: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    sent_date: Schema.Attribute.Date;
    serial: Schema.Attribute.Relation<'oneToOne', 'api::serie.serie'>;
    state: Schema.Attribute.Enumeration<['draft', 'real']>;
    total: Schema.Attribute.Decimal;
    total_base: Schema.Attribute.Decimal;
    total_irpf: Schema.Attribute.Decimal;
    total_vat: Schema.Attribute.Decimal;
    updatable: Schema.Attribute.Boolean;
    updatable_admin: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    user_draft: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    user_last: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    user_real: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    vat_operation: Schema.Attribute.Enumeration<['E1', 'E2', 'E5', 'N1', 'N2', 'S2']>;
    vat_paid_date: Schema.Attribute.DateTime;
    verifactu: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
  };
}

export interface ApiEnergyEnergyCoefficient extends Struct.CollectionTypeSchema {
  collectionName: 'energy_coefficients';
  info: {
    description: 'Comunitat energ\u00E8tica: the share (0-1) of an installation a CUPS gets from start_date to end_date (empty = still in force)';
    displayName: 'Energy coefficient';
    pluralName: 'energy-coefficients';
    singularName: 'energy-coefficient';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    coefficient: Schema.Attribute.Float & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    end_date: Schema.Attribute.Date;
    installation: Schema.Attribute.Relation<'manyToOne', 'api::energy.energy-installation'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::energy.energy-coefficient'> &
      Schema.Attribute.Private;
    notes: Schema.Attribute.Text;
    publishedAt: Schema.Attribute.DateTime;
    start_date: Schema.Attribute.Date & Schema.Attribute.Required;
    supply: Schema.Attribute.Relation<'manyToOne', 'api::energy.energy-supply'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiEnergyEnergyInstallation extends Struct.CollectionTypeSchema {
  collectionName: 'energy_installations';
  info: {
    description: "Comunitat energ\u00E8tica: an installation (Pavell\u00F3, Dip\u00F2sit) whose power is shared among the members' CUPS";
    displayName: 'Energy installation';
    pluralName: 'energy-installations';
    singularName: 'energy-installation';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    active: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    address: Schema.Attribute.String;
    cau: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::energy.energy-installation'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    notes: Schema.Attribute.Text;
    power_kw: Schema.Attribute.Decimal;
    publishedAt: Schema.Attribute.DateTime;
    start_date: Schema.Attribute.Date;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiEnergyEnergySupply extends Struct.CollectionTypeSchema {
  collectionName: 'energy_supplies';
  info: {
    description: 'Comunitat energ\u00E8tica: a supply point (CUPS) of a member contact';
    displayName: 'Energy supply (CUPS)';
    pluralName: 'energy-supplies';
    singularName: 'energy-supply';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    active: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    address: Schema.Attribute.String;
    city: Schema.Attribute.String;
    contact: Schema.Attribute.Relation<'manyToOne', 'api::contact.contact'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    cups: Schema.Attribute.String & Schema.Attribute.Required;
    holder_name: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::energy.energy-supply'> &
      Schema.Attribute.Private;
    notes: Schema.Attribute.Text;
    publishedAt: Schema.Attribute.DateTime;
    submitted: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiEstimatedHourEstimatedHour extends Struct.CollectionTypeSchema {
  collectionName: 'estimated_hours';
  info: {
    displayName: 'EstimatedHours';
    pluralName: 'estimated-hours';
    singularName: 'estimated-hour';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    amount: Schema.Attribute.Decimal;
    comment: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    from: Schema.Attribute.Date;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::estimated-hour.estimated-hour'> &
      Schema.Attribute.Private;
    monthly_quantity: Schema.Attribute.Decimal;
    phase_income: Schema.Attribute.Relation<'manyToOne', 'api::phase-income.phase-income'>;
    price: Schema.Attribute.Decimal;
    publishedAt: Schema.Attribute.DateTime;
    quantity: Schema.Attribute.Decimal;
    quantity_type: Schema.Attribute.Enumeration<['total', 'week', 'month']>;
    to: Schema.Attribute.Date;
    total_amount: Schema.Attribute.Decimal;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    users_permissions_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
  };
}

export interface ApiExpenseTypeExpenseType extends Struct.CollectionTypeSchema {
  collectionName: 'expense_types';
  info: {
    displayName: 'Expense Types';
    pluralName: 'expense-types';
    singularName: 'expense-type';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    capital_goods: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::expense-type.expense-type'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    vat_pct: Schema.Attribute.Decimal;
  };
}

export interface ApiFaceQueueFaceQueue extends Struct.CollectionTypeSchema {
  collectionName: 'face_queues';
  info: {
    displayName: 'Face Queue';
    pluralName: 'face-queues';
    singularName: 'face-queue';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    attempts: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    emitted_invoice: Schema.Attribute.Relation<'oneToOne', 'api::emitted-invoice.emitted-invoice'>;
    invoice: Schema.Attribute.JSON;
    last_status_check: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::face-queue.face-queue'> &
      Schema.Attribute.Private;
    mode: Schema.Attribute.Enumeration<['test', 'real']>;
    publishedAt: Schema.Attribute.DateTime;
    registration_number: Schema.Attribute.String;
    request_body: Schema.Attribute.Text;
    request_url: Schema.Attribute.String;
    response_body: Schema.Attribute.Text;
    response_code: Schema.Attribute.Integer;
    status: Schema.Attribute.Enumeration<['pending', 'registered', 'delivered', 'rejected', 'error']>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiFestiveTypeFestiveType extends Struct.CollectionTypeSchema {
  collectionName: 'festive_types';
  info: {
    displayName: 'Festive Type';
    pluralName: 'festive-types';
    singularName: 'festive-type';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    kind: Schema.Attribute.Enumeration<['festive', 'absence']> & Schema.Attribute.DefaultTo<'festive'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::festive-type.festive-type'> &
      Schema.Attribute.Private;
    max: Schema.Attribute.Integer;
    name: Schema.Attribute.String;
    personal: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiFestiveFestive extends Struct.CollectionTypeSchema {
  collectionName: 'festives';
  info: {
    displayName: 'Festives';
    pluralName: 'festives';
    singularName: 'festive';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    date: Schema.Attribute.Date;
    festive_type: Schema.Attribute.Relation<'oneToOne', 'api::festive-type.festive-type'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::festive.festive'> & Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    users_permissions_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
  };
}

export interface ApiFormSubmissionFormSubmission extends Struct.CollectionTypeSchema {
  collectionName: 'form_submissions';
  info: {
    displayName: 'FormSubmission';
    pluralName: 'form-submissions';
    singularName: 'form-submission';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    email: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::form-submission.form-submission'> &
      Schema.Attribute.Private;
    message: Schema.Attribute.Text;
    name: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
  };
}

export interface ApiHomeMenuHomeMenu extends Struct.SingleTypeSchema {
  collectionName: 'home_menus';
  info: {
    displayName: 'HomeMenu';
    pluralName: 'home-menu-setting';
    singularName: 'home-menu';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    homegroup: Schema.Attribute.Component<'homegroup.homegroup', true>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::home-menu.home-menu'> &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiIncidenceCategoryIncidenceCategory extends Struct.CollectionTypeSchema {
  collectionName: 'incidence_categories';
  info: {
    displayName: 'IncidenceCategory';
    pluralName: 'incidence-categories';
    singularName: 'incidence-category';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::incidence-category.incidence-category'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    order: Schema.Attribute.Integer;
    publishedAt: Schema.Attribute.DateTime;
    system_key: Schema.Attribute.String & Schema.Attribute.Private & Schema.Attribute.Unique;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiIncidenceIncidence extends Struct.CollectionTypeSchema {
  collectionName: 'incidences';
  info: {
    displayName: 'Incidences';
    pluralName: 'incidences';
    singularName: 'incidence';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    category: Schema.Attribute.Relation<'manyToOne', 'api::incidence-category.incidence-category'>;
    closed_date: Schema.Attribute.DateTime;
    closed_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    created_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    description: Schema.Attribute.Text;
    incidence_response: Schema.Attribute.Component<'orders.incidence-response', true>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::incidence.incidence'> &
      Schema.Attribute.Private;
    order: Schema.Attribute.Relation<'manyToOne', 'api::order.order'>;
    publishedAt: Schema.Attribute.DateTime;
    state: Schema.Attribute.Enumeration<['open', 'wip', 'closed']>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiIncomeTypeIncomeType extends Struct.CollectionTypeSchema {
  collectionName: 'income_types';
  info: {
    displayName: 'Income Types';
    pluralName: 'income-types';
    singularName: 'income-type';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::income-type.income-type'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    trashed: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    vat_pct: Schema.Attribute.Decimal;
  };
}

export interface ApiIntegrationApiKey extends Struct.CollectionTypeSchema {
  collectionName: 'api_keys';
  info: {
    description: "Keys of the integrations API (x-api-key), one user each; only the key's SHA-256 is stored";
    displayName: 'API keys';
    pluralName: 'api-keys';
    singularName: 'api-key';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    issued_by: Schema.Attribute.Integer;
    key_hash: Schema.Attribute.String & Schema.Attribute.Required & Schema.Attribute.Private;
    last_used_at: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::integration.api-key'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    prefix: Schema.Attribute.String & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    revoked_at: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    user_id: Schema.Attribute.Integer & Schema.Attribute.Required;
  };
}

export interface ApiIntegrationIntegrationRef extends Struct.CollectionTypeSchema {
  collectionName: 'integration_refs';
  info: {
    description: "Which order or delivery point each external_id of a member's system is; unique per (owner_id, kind, external_id) by a database index; requested_date = the day the member asked for, when the order went to a later route day";
    displayName: 'Integration refs';
    pluralName: 'integration-refs';
    singularName: 'integration-ref';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    contact_id: Schema.Attribute.Integer;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    external_id: Schema.Attribute.String & Schema.Attribute.Required;
    kind: Schema.Attribute.Enumeration<['order', 'contact']> & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::integration.integration-ref'> &
      Schema.Attribute.Private;
    order_id: Schema.Attribute.Integer;
    owner_id: Schema.Attribute.Integer & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    requested_date: Schema.Attribute.Date;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiInvoiceInboxInvoiceInbox extends Struct.CollectionTypeSchema {
  collectionName: 'invoice_inboxes';
  info: {
    description: 'Received invoices, expenses and diets sent by email, waiting to be reviewed (issues/493)';
    displayName: 'Invoice Inbox';
    pluralName: 'invoice-inboxes';
    singularName: 'invoice-inbox';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    assigned_user_id: Schema.Attribute.Integer;
    body_text: Schema.Attribute.Text;
    contact: Schema.Attribute.Relation<'oneToOne', 'api::contact.contact'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    file: Schema.Attribute.Media<'images' | 'files'>;
    file_name: Schema.Attribute.String;
    from_email: Schema.Attribute.String;
    kind: Schema.Attribute.Enumeration<['invoice', 'expense', 'diet']> &
      Schema.Attribute.DefaultTo<'invoice'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::invoice-inbox.invoice-inbox'> &
      Schema.Attribute.Private;
    message_ref: Schema.Attribute.String & Schema.Attribute.Private;
    parse_error: Schema.Attribute.String;
    parsed: Schema.Attribute.JSON;
    project: Schema.Attribute.Relation<'oneToOne', 'api::project.project'>;
    project_code: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    received_at: Schema.Attribute.DateTime;
    received_expense: Schema.Attribute.Relation<'oneToOne', 'api::received-expense.received-expense'>;
    received_invoice: Schema.Attribute.Relation<'oneToOne', 'api::received-invoice.received-invoice'>;
    sender_user_id: Schema.Attribute.Integer;
    state: Schema.Attribute.Enumeration<['pending', 'done', 'discarded']> &
      Schema.Attribute.DefaultTo<'pending'>;
    subject: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiJustificationJustification extends Struct.CollectionTypeSchema {
  collectionName: 'justifications';
  info: {
    displayName: 'Justifications';
    pluralName: 'justifications';
    singularName: 'justification';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    emitted_invoice: Schema.Attribute.Relation<'oneToOne', 'api::emitted-invoice.emitted-invoice'>;
    hours: Schema.Attribute.Decimal;
    justification_type: Schema.Attribute.Enumeration<['real', 'estimated']> &
      Schema.Attribute.DefaultTo<'real'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::justification.justification'> &
      Schema.Attribute.Private;
    month: Schema.Attribute.Integer;
    project: Schema.Attribute.Relation<'oneToOne', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    quantity: Schema.Attribute.Decimal;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    users_permissions_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    year: Schema.Attribute.Integer;
  };
}

export interface ApiKanbanViewKanbanView extends Struct.CollectionTypeSchema {
  collectionName: 'kanban_views';
  info: {
    displayName: 'Kanban View';
    pluralName: 'kanban-views';
    singularName: 'kanban-view';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    cardViewJSON: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::kanban-view.kanban-view'> &
      Schema.Attribute.Private;
    projectId: Schema.Attribute.Integer;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    userId: Schema.Attribute.Integer;
    view: Schema.Attribute.String;
  };
}

export interface ApiLegalFormLegalForm extends Struct.CollectionTypeSchema {
  collectionName: 'legal_forms';
  info: {
    displayName: 'Legal Forms';
    pluralName: 'legal-forms';
    singularName: 'legal-form';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::legal-form.legal-form'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiLogoLogo extends Struct.CollectionTypeSchema {
  collectionName: 'logos';
  info: {
    displayName: 'Logos';
    pluralName: 'logos';
    singularName: 'logo';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::logo.logo'> & Schema.Attribute.Private;
    logo: Schema.Attribute.Media<'images'>;
    order: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<10>;
    publishedAt: Schema.Attribute.DateTime;
    trashed: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    url: Schema.Attribute.String;
  };
}

export interface ApiMeMe extends Struct.SingleTypeSchema {
  collectionName: 'us';
  info: {
    displayName: 'me';
    pluralName: 'me-setting';
    singularName: 'me';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    address: Schema.Attribute.String;
    aeat_activity: Schema.Attribute.String;
    aeat_activity_code: Schema.Attribute.String;
    aeat_cnae: Schema.Attribute.String;
    aeat_iae: Schema.Attribute.String;
    aeat_vat_390_exempt: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    bank_account_default: Schema.Attribute.Relation<'oneToOne', 'api::bank-account.bank-account'>;
    bank_account_irpf: Schema.Attribute.Relation<'oneToOne', 'api::bank-account.bank-account'>;
    bank_account_payroll: Schema.Attribute.Relation<'oneToOne', 'api::bank-account.bank-account'>;
    bank_account_ss: Schema.Attribute.Relation<'oneToOne', 'api::bank-account.bank-account'>;
    bank_account_vat: Schema.Attribute.Relation<'oneToOne', 'api::bank-account.bank-account'>;
    ccc: Schema.Attribute.String;
    certificate_pwd: Schema.Attribute.String & Schema.Attribute.Private;
    city: Schema.Attribute.String;
    contact_form_email: Schema.Attribute.String;
    contact_form_text: Schema.Attribute.RichText;
    contact_form_thankyou: Schema.Attribute.RichText;
    country: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    dir3_api_token: Schema.Attribute.String & Schema.Attribute.Private;
    dir3_api_url: Schema.Attribute.String;
    email: Schema.Attribute.Email;
    face: Schema.Attribute.Enumeration<['no', 'test', 'real']>;
    face_certificate: Schema.Attribute.Media<'files'>;
    face_certificate_password: Schema.Attribute.String & Schema.Attribute.Private;
    face_invoice_format: Schema.Attribute.Enumeration<['ubl', 'facturae']> &
      Schema.Attribute.DefaultTo<'facturae'>;
    face_real_endpoint: Schema.Attribute.String;
    face_test_endpoint: Schema.Attribute.String;
    front_url: Schema.Attribute.String;
    google_credentials: Schema.Attribute.Media<'files'>;
    ical: Schema.Attribute.String;
    invoice_email: Schema.Attribute.String;
    invoice_footer: Schema.Attribute.Text;
    invoice_inbox_senders: Schema.Attribute.Text;
    invoice_parser_api_token: Schema.Attribute.String & Schema.Attribute.Private;
    invoice_parser_api_url: Schema.Attribute.String;
    invoice_subject: Schema.Attribute.String;
    invoice_template: Schema.Attribute.Text;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::me.me'> & Schema.Attribute.Private;
    logo: Schema.Attribute.Media<'images'>;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    nif: Schema.Attribute.String;
    options: Schema.Attribute.Component<'options.options', false>;
    order_footer: Schema.Attribute.Text;
    orders_options: Schema.Attribute.Component<'options.orders-options', false>;
    pdf_invoice_parser: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    phone: Schema.Attribute.String;
    postcode: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    quote_footer: Schema.Attribute.Text;
    quotes: Schema.Attribute.Component<'options.quotes', false>;
    state: Schema.Attribute.String;
    task_emails: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    time_zone: Schema.Attribute.String & Schema.Attribute.DefaultTo<'Europe/Andorra'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    verifactu: Schema.Attribute.Enumeration<['no', 'test', 'real']>;
  };
}

export interface ApiMemberNoticeMemberNotice extends Struct.CollectionTypeSchema {
  collectionName: 'member_notices';
  info: {
    displayName: 'MemberNotice';
    pluralName: 'member-notices';
    singularName: 'member-notice';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    kind: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::member-notice.member-notice'> &
      Schema.Attribute.Private;
    orders: Schema.Attribute.JSON;
    publishedAt: Schema.Attribute.DateTime;
    read: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    text: Schema.Attribute.Text;
    title: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    user: Schema.Attribute.Relation<'manyToOne', 'plugin::users-permissions.user'>;
  };
}

export interface ApiMonthMonth extends Struct.CollectionTypeSchema {
  collectionName: 'months';
  info: {
    displayName: 'Months';
    pluralName: 'months';
    singularName: 'month';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::month.month'> & Schema.Attribute.Private;
    month: Schema.Attribute.Integer;
    month_number: Schema.Attribute.String;
    name: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiNotificationNotification extends Struct.CollectionTypeSchema {
  collectionName: 'notifications';
  info: {
    description: 'What a person has not seen yet (issues/462): one row per person and element, deleted when she opens or changes it';
    displayName: 'Notification';
    pluralName: 'notifications';
    singularName: 'notification';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    actor: Schema.Attribute.Integer;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    event: Schema.Attribute.String;
    item: Schema.Attribute.Integer & Schema.Attribute.Required;
    kind: Schema.Attribute.Enumeration<['incidence', 'point_request', 'invoice', 'inbox', 'task']> &
      Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::notification.notification'> &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    recipient: Schema.Attribute.Integer & Schema.Attribute.Required;
    text: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiOrderOrder extends Struct.CollectionTypeSchema {
  collectionName: 'orders';
  info: {
    displayName: 'Orders';
    pluralName: 'orders';
    singularName: 'order';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    collection_order: Schema.Attribute.Relation<'manyToOne', 'api::order.order'>;
    collection_orders: Schema.Attribute.Relation<'oneToMany', 'api::order.order'>;
    collection_pickup_date: Schema.Attribute.Date;
    collection_pickup_route: Schema.Attribute.Relation<'oneToOne', 'api::route.route'>;
    collection_point: Schema.Attribute.Relation<'oneToOne', 'api::contact.contact'>;
    comments: Schema.Attribute.Text;
    contact: Schema.Attribute.Relation<'oneToOne', 'api::contact.contact'>;
    contact_address: Schema.Attribute.String;
    contact_city: Schema.Attribute.String;
    contact_legal_form: Schema.Attribute.Relation<'oneToOne', 'api::legal-form.legal-form'>;
    contact_name: Schema.Attribute.String;
    contact_nif: Schema.Attribute.String;
    contact_notes: Schema.Attribute.Text;
    contact_phone: Schema.Attribute.String;
    contact_pickup_discount: Schema.Attribute.Decimal;
    contact_postcode: Schema.Attribute.String;
    contact_time_slot_1_end: Schema.Attribute.Decimal;
    contact_time_slot_1_ini: Schema.Attribute.Decimal;
    contact_time_slot_2_end: Schema.Attribute.Decimal;
    contact_time_slot_2_ini: Schema.Attribute.Decimal;
    contact_trade_name: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    delivery_date: Schema.Attribute.Date;
    delivery_type: Schema.Attribute.Relation<'oneToOne', 'api::delivery-type.delivery-type'>;
    deposit_date: Schema.Attribute.DateTime;
    deposit_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    emitted_invoice: Schema.Attribute.Relation<'oneToOne', 'api::emitted-invoice.emitted-invoice'>;
    emitted_invoice_datetime: Schema.Attribute.DateTime;
    estimated_delivery_date: Schema.Attribute.Date;
    fragile: Schema.Attribute.Boolean;
    incidences: Schema.Attribute.Relation<'oneToMany', 'api::incidence.incidence'>;
    is_collection_order: Schema.Attribute.Boolean;
    kilograms: Schema.Attribute.Decimal;
    last_mile: Schema.Attribute.Boolean;
    late_order: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    late_pickup: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    late_surcharge: Schema.Attribute.Decimal;
    lines: Schema.Attribute.Component<'orders.lines', true>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::order.order'> & Schema.Attribute.Private;
    multidelivery_discount: Schema.Attribute.Decimal;
    owner: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    picked_up: Schema.Attribute.Boolean;
    pickup: Schema.Attribute.Relation<'oneToOne', 'api::pickup.pickup'>;
    pickup_date: Schema.Attribute.DateTime;
    pickup_point: Schema.Attribute.Boolean;
    pickup_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    price: Schema.Attribute.Decimal;
    product: Schema.Attribute.Relation<'oneToOne', 'api::product.product'>;
    provider_order_number: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    refrigerated: Schema.Attribute.Boolean;
    route: Schema.Attribute.Relation<'oneToOne', 'api::route.route'>;
    route_date: Schema.Attribute.Date;
    route_rate: Schema.Attribute.Relation<'oneToOne', 'api::route-rate.route-rate'>;
    route_redirected_from: Schema.Attribute.String;
    status: Schema.Attribute.Enumeration<
      ['pending', 'deposited', 'processed', 'delivered', 'invoiced', 'cancelled', 'distributing', 'lastmile']
    >;
    transfer: Schema.Attribute.Boolean;
    transfer_end_date: Schema.Attribute.DateTime;
    transfer_end_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    transfer_pickup_destination: Schema.Attribute.Relation<'oneToOne', 'api::pickup.pickup'>;
    transfer_pickup_origin: Schema.Attribute.Relation<'oneToOne', 'api::pickup.pickup'>;
    transfer_route: Schema.Attribute.Relation<'oneToOne', 'api::route.route'>;
    transfer_route_date: Schema.Attribute.Date;
    transfer_start_date: Schema.Attribute.DateTime;
    transfer_start_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    units: Schema.Attribute.Integer;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    volume_discount: Schema.Attribute.Decimal;
  };
}

export interface ApiOrdersImportOrdersImport extends Struct.CollectionTypeSchema {
  collectionName: 'orders_imports';
  info: {
    displayName: 'OrdersImports';
    pluralName: 'orders-imports';
    singularName: 'orders-import';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    file: Schema.Attribute.Media<'files'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::orders-import.orders-import'> &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    users_permissions_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
  };
}

export interface ApiPaymentMethodPaymentMethod extends Struct.CollectionTypeSchema {
  collectionName: 'payment_methods';
  info: {
    displayName: 'Payment Methods';
    pluralName: 'payment-methods';
    singularName: 'payment-method';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    bank_account: Schema.Attribute.Relation<'oneToOne', 'api::bank-account.bank-account'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    default: Schema.Attribute.Boolean;
    description: Schema.Attribute.RichText;
    invoice_text: Schema.Attribute.Text;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::payment-method.payment-method'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    nameTreasury: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiPayrollPayroll extends Struct.CollectionTypeSchema {
  collectionName: 'payrolls';
  info: {
    displayName: 'Payroll';
    pluralName: 'payrolls';
    singularName: 'payroll';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    bank_account: Schema.Attribute.Relation<'oneToOne', 'api::bank-account.bank-account'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    emitted: Schema.Attribute.Date;
    extra: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    flexible_base: Schema.Attribute.Decimal;
    irpf_base: Schema.Attribute.Decimal;
    irpf_date: Schema.Attribute.Date;
    irpf_paid_date: Schema.Attribute.Date;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::payroll.payroll'> & Schema.Attribute.Private;
    month: Schema.Attribute.Relation<'oneToOne', 'api::month.month'>;
    net_base: Schema.Attribute.Decimal;
    net_date: Schema.Attribute.Date;
    other_base: Schema.Attribute.Decimal;
    other_date: Schema.Attribute.Date;
    paid: Schema.Attribute.Boolean;
    paid_date: Schema.Attribute.Date;
    partial_payments: Schema.Attribute.JSON;
    publishedAt: Schema.Attribute.DateTime;
    ss_base: Schema.Attribute.Decimal;
    ss_date: Schema.Attribute.Date;
    total: Schema.Attribute.Decimal;
    total_base: Schema.Attribute.Decimal;
    total_irpf: Schema.Attribute.Decimal;
    total_vat: Schema.Attribute.Decimal;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    users_permissions_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    year: Schema.Attribute.Relation<'oneToOne', 'api::year.year'>;
  };
}

export interface ApiPhaseExpensePhaseExpense extends Struct.CollectionTypeSchema {
  collectionName: 'phase_expenses';
  info: {
    displayName: 'PhaseExpense';
    pluralName: 'phase-expenses';
    singularName: 'phase-expense';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    amount: Schema.Attribute.Decimal;
    bank_account: Schema.Attribute.Relation<'oneToOne', 'api::bank-account.bank-account'>;
    concept: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    date: Schema.Attribute.Date;
    date_estimate_document: Schema.Attribute.Date;
    expense: Schema.Attribute.Relation<'oneToOne', 'api::received-expense.received-expense'>;
    expense_type: Schema.Attribute.Relation<'oneToOne', 'api::expense-type.expense-type'>;
    invoice: Schema.Attribute.Relation<'oneToOne', 'api::received-invoice.received-invoice'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::phase-expense.phase-expense'> &
      Schema.Attribute.Private;
    paid: Schema.Attribute.Boolean;
    position: Schema.Attribute.Integer;
    project_original_phase: Schema.Attribute.Relation<
      'manyToOne',
      'api::project-original-phase.project-original-phase'
    >;
    project_phase: Schema.Attribute.Relation<'manyToOne', 'api::project-phase.project-phase'>;
    provider: Schema.Attribute.Relation<'oneToOne', 'api::contact.contact'>;
    publishedAt: Schema.Attribute.DateTime;
    quantity: Schema.Attribute.Decimal;
    total_amount: Schema.Attribute.Decimal;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    vat_pct: Schema.Attribute.Integer;
    warning: Schema.Attribute.Boolean;
  };
}

export interface ApiPhaseIncomePhaseIncome extends Struct.CollectionTypeSchema {
  collectionName: 'phase_incomes';
  info: {
    displayName: 'PhaseIncome';
    pluralName: 'phase-incomes';
    singularName: 'phase-income';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    amount: Schema.Attribute.Decimal;
    bank_account: Schema.Attribute.Relation<'oneToOne', 'api::bank-account.bank-account'>;
    client: Schema.Attribute.Relation<'oneToOne', 'api::contact.contact'>;
    concept: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    date: Schema.Attribute.Date;
    date_estimate_document: Schema.Attribute.Date;
    estimated_hours: Schema.Attribute.Relation<'oneToMany', 'api::estimated-hour.estimated-hour'>;
    income: Schema.Attribute.Relation<'oneToOne', 'api::received-income.received-income'>;
    income_type: Schema.Attribute.Relation<'oneToOne', 'api::income-type.income-type'>;
    invoice: Schema.Attribute.Relation<'oneToOne', 'api::emitted-invoice.emitted-invoice'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::phase-income.phase-income'> &
      Schema.Attribute.Private;
    paid: Schema.Attribute.Boolean;
    position: Schema.Attribute.Integer;
    project_original_phase: Schema.Attribute.Relation<
      'manyToOne',
      'api::project-original-phase.project-original-phase'
    >;
    project_phase: Schema.Attribute.Relation<'manyToOne', 'api::project-phase.project-phase'>;
    publishedAt: Schema.Attribute.DateTime;
    quantity: Schema.Attribute.Decimal;
    total_amount: Schema.Attribute.Decimal;
    total_estimated_hours: Schema.Attribute.Decimal;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    vat_pct: Schema.Attribute.Integer;
    warning: Schema.Attribute.Boolean;
  };
}

export interface ApiPickupPickup extends Struct.CollectionTypeSchema {
  collectionName: 'pickups';
  info: {
    displayName: 'Pickups';
    pluralName: 'pickups';
    singularName: 'pickup';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    alias: Schema.Attribute.String;
    allowed_users: Schema.Attribute.Relation<'oneToMany', 'plugin::users-permissions.user'>;
    city: Schema.Attribute.Relation<'oneToOne', 'api::city.city'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::pickup.pickup'> & Schema.Attribute.Private;
    message: Schema.Attribute.Text;
    name: Schema.Attribute.String;
    pickup: Schema.Attribute.Boolean;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiPivotTableViewPivotTableView extends Struct.CollectionTypeSchema {
  collectionName: 'pivot_table_views';
  info: {
    displayName: 'PivotTableView';
    pluralName: 'pivot-table-views';
    singularName: 'pivot-table-view';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    config: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    identifier: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::pivot-table-view.pivot-table-view'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    owner_user: Schema.Attribute.Integer;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiPointRoutePointRoute extends Struct.CollectionTypeSchema {
  collectionName: 'point_routes';
  info: {
    description: 'A route setting of one delivery point (issues/351): extraordinary, main or cancelled';
    displayName: 'PointRoute';
    pluralName: 'point-routes';
    singularName: 'point-route';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    cancelled: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    contact: Schema.Attribute.Relation<'manyToOne', 'api::contact.contact'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    extra: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::point-route.point-route'> &
      Schema.Attribute.Private;
    main: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    publishedAt: Schema.Attribute.DateTime;
    route: Schema.Attribute.Relation<'manyToOne', 'api::route.route'>;
    time_from: Schema.Attribute.Time;
    time_from_2: Schema.Attribute.Time;
    time_to: Schema.Attribute.Time;
    time_to_2: Schema.Attribute.Time;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiProductProduct extends Struct.CollectionTypeSchema {
  collectionName: 'products';
  info: {
    displayName: 'Product';
    pluralName: 'products';
    singularName: 'product';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    base: Schema.Attribute.Decimal;
    code: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::product.product'> & Schema.Attribute.Private;
    name: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    trashed: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    vat: Schema.Attribute.Decimal;
  };
}

export interface ApiProjectDocumentProjectDocument extends Struct.CollectionTypeSchema {
  collectionName: 'project_documents';
  info: {
    displayName: 'Project Documents';
    pluralName: 'project-documents';
    singularName: 'project-document';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    expenseId: Schema.Attribute.Integer;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::project-document.project-document'> &
      Schema.Attribute.Private;
    phaseId: Schema.Attribute.Integer;
    project: Schema.Attribute.Relation<'oneToOne', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    received_expense: Schema.Attribute.Relation<'oneToOne', 'api::received-expense.received-expense'>;
    received_invoice: Schema.Attribute.Relation<'oneToOne', 'api::received-invoice.received-invoice'>;
    subphaseId: Schema.Attribute.Integer;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiProjectLikelihoodProjectLikelihood extends Struct.CollectionTypeSchema {
  collectionName: 'project_likelihoods';
  info: {
    displayName: 'project_likelihood';
    pluralName: 'project-likelihoods';
    singularName: 'project-likelihood';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::project-likelihood.project-likelihood'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiProjectOriginalPhaseProjectOriginalPhase extends Struct.CollectionTypeSchema {
  collectionName: 'project_original_phases';
  info: {
    displayName: 'ProjectOriginalPhases';
    pluralName: 'project-original-phases';
    singularName: 'project-original-phase';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    expenses: Schema.Attribute.Relation<'oneToMany', 'api::phase-expense.phase-expense'>;
    incomes: Schema.Attribute.Relation<'oneToMany', 'api::phase-income.phase-income'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::project-original-phase.project-original-phase'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    position: Schema.Attribute.Integer;
    project: Schema.Attribute.Relation<'manyToOne', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiProjectPhaseProjectPhase extends Struct.CollectionTypeSchema {
  collectionName: 'project_phases';
  info: {
    displayName: 'ProjectPhases';
    pluralName: 'project-phases';
    singularName: 'project-phase';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    expenses: Schema.Attribute.Relation<'oneToMany', 'api::phase-expense.phase-expense'>;
    incomes: Schema.Attribute.Relation<'oneToMany', 'api::phase-income.phase-income'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::project-phase.project-phase'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    position: Schema.Attribute.Integer;
    project: Schema.Attribute.Relation<'manyToOne', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiProjectScopeProjectScope extends Struct.CollectionTypeSchema {
  collectionName: 'project_scopes';
  info: {
    displayName: 'Scopes';
    pluralName: 'project-scopes';
    singularName: 'project-scope';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    code: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    disabled: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    group: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::project-scope.project-scope'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    short_name: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiProjectSerieProjectSerie extends Struct.CollectionTypeSchema {
  collectionName: 'project_series';
  info: {
    description: 'Series that number the projects: [2026-001] Name';
    displayName: 'ProjectSeries';
    pluralName: 'project-series';
    singularName: 'project-serie';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    active: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    last_number: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    leading_zeros: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<3>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::project-serie.project-serie'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required & Schema.Attribute.Unique;
    prefix: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    suffix: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiProjectStateProjectState extends Struct.CollectionTypeSchema {
  collectionName: 'project_states';
  info: {
    displayName: 'Project States';
    pluralName: 'project-states';
    singularName: 'project-state';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    can_assign_activities: Schema.Attribute.Boolean;
    can_assign_documents: Schema.Attribute.Boolean;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::project-state.project-state'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiProjectTypeProjectType extends Struct.CollectionTypeSchema {
  collectionName: 'project_types';
  info: {
    displayName: 'Project Types';
    pluralName: 'project-types';
    singularName: 'project-type';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::project-type.project-type'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiProjectProject extends Struct.CollectionTypeSchema {
  collectionName: 'projects';
  info: {
    displayName: 'Projects';
    pluralName: 'projects';
    singularName: 'project';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    activities: Schema.Attribute.Relation<'oneToMany', 'api::activity.activity'>;
    activity_types: Schema.Attribute.Relation<'oneToMany', 'api::activity-type.activity-type'>;
    auto_invoicing: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    billing_mode: Schema.Attribute.Enumeration<['project', 'hours']>;
    clients: Schema.Attribute.Relation<'manyToMany', 'api::contact.contact'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    creation_step: Schema.Attribute.Enumeration<
      ['basic_data', 'phases_budget', 'planning', 'confirmation', 'completed']
    >;
    date_end: Schema.Attribute.Date;
    date_start: Schema.Attribute.Date;
    default_dedication_type: Schema.Attribute.Relation<'oneToOne', 'api::dedication-type.dedication-type'>;
    description: Schema.Attribute.RichText;
    diets: Schema.Attribute.Relation<'oneToMany', 'api::diet.diet'>;
    documents: Schema.Attribute.Media<'images' | 'files' | 'videos', true>;
    emitted_grants: Schema.Attribute.Relation<'oneToMany', 'api::emitted-grant.emitted-grant'>;
    emitted_invoices: Schema.Attribute.Relation<'oneToMany', 'api::emitted-invoice.emitted-invoice'>;
    global_activity_types: Schema.Attribute.Relation<'manyToMany', 'api::activity-type.activity-type'>;
    grantable: Schema.Attribute.Boolean;
    grantable_amount: Schema.Attribute.Decimal;
    grantable_amount_total: Schema.Attribute.Decimal;
    grantable_cofinancing: Schema.Attribute.Decimal;
    grantable_cofinancing_pct: Schema.Attribute.Decimal;
    grantable_contacts: Schema.Attribute.Component<'grantable-contact.grantable-contact', true>;
    grantable_date: Schema.Attribute.Date;
    grantable_estructural_pct: Schema.Attribute.Decimal;
    grantable_intercooperation: Schema.Attribute.Boolean;
    grantable_leader: Schema.Attribute.Relation<'oneToOne', 'api::contact.contact'>;
    grantable_reference: Schema.Attribute.String;
    grantable_structural_expenses: Schema.Attribute.Decimal;
    grantable_structural_expenses_justify_invoices: Schema.Attribute.Decimal;
    grantable_years: Schema.Attribute.Component<'grantable.grantable-year', true>;
    intercooperations: Schema.Attribute.Relation<'manyToMany', 'api::contact.contact'>;
    internal_notes: Schema.Attribute.Text;
    invoice_hours_price: Schema.Attribute.Decimal & Schema.Attribute.DefaultTo<0>;
    is_mother: Schema.Attribute.Boolean;
    justification_date: Schema.Attribute.Date;
    leader: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    linked_emitted_invoices: Schema.Attribute.Relation<'manyToMany', 'api::emitted-invoice.emitted-invoice'>;
    linked_received_expenses: Schema.Attribute.Relation<
      'manyToMany',
      'api::received-expense.received-expense'
    >;
    linked_received_incomes: Schema.Attribute.Relation<'manyToMany', 'api::received-income.received-income'>;
    linked_received_invoices: Schema.Attribute.Relation<
      'manyToMany',
      'api::received-invoice.received-invoice'
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::project.project'> & Schema.Attribute.Private;
    mother: Schema.Attribute.Relation<'oneToOne', 'api::project.project'>;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    periodification: Schema.Attribute.Component<'periodification.periodification', true>;
    project_likelihood: Schema.Attribute.Relation<'oneToOne', 'api::project-likelihood.project-likelihood'>;
    project_original_phases: Schema.Attribute.Relation<
      'oneToMany',
      'api::project-original-phase.project-original-phase'
    >;
    project_phases: Schema.Attribute.Relation<'oneToMany', 'api::project-phase.project-phase'>;
    project_scope: Schema.Attribute.Relation<'oneToOne', 'api::project-scope.project-scope'>;
    project_serie: Schema.Attribute.Relation<'manyToOne', 'api::project-serie.project-serie'>;
    project_state: Schema.Attribute.Relation<'oneToOne', 'api::project-state.project-state'>;
    project_type: Schema.Attribute.Relation<'oneToOne', 'api::project-type.project-type'>;
    publishedAt: Schema.Attribute.DateTime;
    purpose: Schema.Attribute.RichText;
    quotes: Schema.Attribute.Relation<'oneToMany', 'api::quote.quote'>;
    received_expenses: Schema.Attribute.Relation<'oneToMany', 'api::received-expense.received-expense'>;
    received_grants: Schema.Attribute.Relation<'oneToMany', 'api::received-grant.received-grant'>;
    received_incomes: Schema.Attribute.Relation<'oneToMany', 'api::received-income.received-income'>;
    received_invoices: Schema.Attribute.Relation<'oneToMany', 'api::received-invoice.received-invoice'>;
    region: Schema.Attribute.Relation<'oneToOne', 'api::region.region'>;
    serie_number: Schema.Attribute.Integer;
    strategies: Schema.Attribute.Relation<'manyToMany', 'api::strategy.strategy'>;
    structural_expenses: Schema.Attribute.Boolean;
    structural_expenses_pct: Schema.Attribute.Decimal;
    tickets: Schema.Attribute.Relation<'oneToMany', 'api::ticket.ticket'>;
    title: Schema.Attribute.String;
    trashed: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    treasury_annotations: Schema.Attribute.Relation<'oneToMany', 'api::treasury.treasury'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiQuoteQuote extends Struct.CollectionTypeSchema {
  collectionName: 'quotes';
  info: {
    displayName: 'Quotes';
    pluralName: 'quotes';
    singularName: 'quote';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    accepted: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    accepted_date: Schema.Attribute.Date;
    code: Schema.Attribute.String;
    comments: Schema.Attribute.RichText;
    comments_internal: Schema.Attribute.RichText;
    contact: Schema.Attribute.Relation<'oneToOne', 'api::contact.contact'>;
    contact_info: Schema.Attribute.Component<'contact.contact-data', false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    document_concept: Schema.Attribute.String;
    emitted: Schema.Attribute.Date;
    lines: Schema.Attribute.Component<'invoice-line.invoice-line', true>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::quote.quote'> & Schema.Attribute.Private;
    number: Schema.Attribute.Integer;
    pdf: Schema.Attribute.String;
    proforma: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    project: Schema.Attribute.Relation<'manyToOne', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    sent: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    sent_date: Schema.Attribute.Date;
    serial: Schema.Attribute.Relation<'oneToOne', 'api::serie.serie'>;
    total: Schema.Attribute.Decimal;
    total_base: Schema.Attribute.Decimal;
    total_irpf: Schema.Attribute.Decimal;
    total_vat: Schema.Attribute.Decimal;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiReceivedExpenseReceivedExpense extends Struct.CollectionTypeSchema {
  collectionName: 'received_expenses';
  info: {
    displayName: 'Received Expenses';
    pluralName: 'received-expenses';
    singularName: 'received-expense';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    bank_account: Schema.Attribute.Relation<'oneToOne', 'api::bank-account.bank-account'>;
    code: Schema.Attribute.String;
    comments: Schema.Attribute.RichText;
    comments_internal: Schema.Attribute.RichText;
    contact: Schema.Attribute.Relation<'oneToOne', 'api::contact.contact'>;
    contact_info: Schema.Attribute.Component<'contact.contact-data', false>;
    contact_invoice_number: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    deductible_vat_pct: Schema.Attribute.Decimal;
    document_concept: Schema.Attribute.String;
    document_type: Schema.Attribute.Relation<'oneToOne', 'api::document-type.document-type'>;
    documents: Schema.Attribute.Media<'images' | 'files' | 'videos', true>;
    emitted: Schema.Attribute.Date;
    irpf_paid_date: Schema.Attribute.Date;
    lines: Schema.Attribute.Component<'invoice-line.ticket-line', true>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::received-expense.received-expense'> &
      Schema.Attribute.Private;
    number: Schema.Attribute.Integer;
    paid: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    paid_by_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    paid_date: Schema.Attribute.Date;
    partial_payments: Schema.Attribute.JSON;
    paybefore: Schema.Attribute.Date;
    payment_method: Schema.Attribute.Relation<'oneToOne', 'api::payment-method.payment-method'>;
    project: Schema.Attribute.Relation<'manyToOne', 'api::project.project'>;
    projects: Schema.Attribute.Relation<'manyToMany', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    reimbursed_bank_account: Schema.Attribute.Relation<'oneToOne', 'api::bank-account.bank-account'>;
    reimbursed_date: Schema.Attribute.Date;
    reimbursed_in_payroll: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    sent: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    sent_date: Schema.Attribute.Date;
    serial: Schema.Attribute.Relation<'oneToOne', 'api::serie.serie'>;
    total: Schema.Attribute.Decimal;
    total_base: Schema.Attribute.Decimal;
    total_irpf: Schema.Attribute.Decimal;
    total_vat: Schema.Attribute.Decimal;
    updatable: Schema.Attribute.Boolean;
    updatable_admin: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    vat_paid_date: Schema.Attribute.DateTime;
  };
}

export interface ApiReceivedGrantReceivedGrant extends Struct.CollectionTypeSchema {
  collectionName: 'received_grants';
  info: {
    displayName: 'Received Grants';
    pluralName: 'received-grants';
    singularName: 'received-grant';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    code: Schema.Attribute.String;
    comments: Schema.Attribute.RichText;
    contact: Schema.Attribute.Relation<'oneToOne', 'api::contact.contact'>;
    contact_grant_number: Schema.Attribute.String;
    convocatory: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    department: Schema.Attribute.String;
    documents: Schema.Attribute.Media<'images' | 'files' | 'videos', true>;
    emitted: Schema.Attribute.Date;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::received-grant.received-grant'> &
      Schema.Attribute.Private;
    number: Schema.Attribute.Integer;
    paid: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    paid_date: Schema.Attribute.Date;
    payment_method: Schema.Attribute.Relation<'oneToOne', 'api::payment-method.payment-method'>;
    project: Schema.Attribute.Relation<'manyToOne', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    serial: Schema.Attribute.Relation<'oneToOne', 'api::serie.serie'>;
    total: Schema.Attribute.Decimal;
    total_base: Schema.Attribute.Decimal;
    total_irpf: Schema.Attribute.Decimal;
    total_vat: Schema.Attribute.Decimal;
    updatable: Schema.Attribute.Boolean;
    updatable_admin: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiReceivedIncomeReceivedIncome extends Struct.CollectionTypeSchema {
  collectionName: 'received_incomes';
  info: {
    displayName: 'Received Incomes';
    pluralName: 'received-incomes';
    singularName: 'received-income';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    bank_account: Schema.Attribute.Relation<'oneToOne', 'api::bank-account.bank-account'>;
    code: Schema.Attribute.String;
    comments: Schema.Attribute.RichText;
    comments_internal: Schema.Attribute.RichText;
    contact: Schema.Attribute.Relation<'oneToOne', 'api::contact.contact'>;
    contact_info: Schema.Attribute.Component<'contact.contact-data', false>;
    contact_invoice_number: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    deductible_vat_pct: Schema.Attribute.Decimal;
    document_concept: Schema.Attribute.String;
    document_type: Schema.Attribute.Relation<'oneToOne', 'api::document-type.document-type'>;
    documents: Schema.Attribute.Media<'images' | 'files' | 'videos', true>;
    emitted: Schema.Attribute.Date;
    estimated_payment: Schema.Attribute.Date;
    lines: Schema.Attribute.Component<'invoice-line.ticket-line', true>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::received-income.received-income'> &
      Schema.Attribute.Private;
    number: Schema.Attribute.Integer;
    paid: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    paid_date: Schema.Attribute.Date;
    partial_payments: Schema.Attribute.JSON;
    paybefore: Schema.Attribute.Date;
    payment_method: Schema.Attribute.Relation<'oneToOne', 'api::payment-method.payment-method'>;
    project: Schema.Attribute.Relation<'manyToOne', 'api::project.project'>;
    projects: Schema.Attribute.Relation<'manyToMany', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    sent: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    sent_date: Schema.Attribute.Date;
    serial: Schema.Attribute.Relation<'oneToOne', 'api::serie.serie'>;
    total: Schema.Attribute.Decimal;
    total_base: Schema.Attribute.Decimal;
    total_irpf: Schema.Attribute.Decimal;
    total_vat: Schema.Attribute.Decimal;
    updatable: Schema.Attribute.Boolean;
    updatable_admin: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    vat_operation: Schema.Attribute.Enumeration<['E1', 'E2', 'E5', 'N1', 'N2', 'S2']>;
    vat_paid_date: Schema.Attribute.DateTime;
  };
}

export interface ApiReceivedInvoiceReceivedInvoice extends Struct.CollectionTypeSchema {
  collectionName: 'received_invoices';
  info: {
    displayName: 'Received Invoices';
    pluralName: 'received-invoices';
    singularName: 'received-invoice';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    bank_account: Schema.Attribute.Relation<'oneToOne', 'api::bank-account.bank-account'>;
    code: Schema.Attribute.String;
    comments: Schema.Attribute.RichText;
    comments_internal: Schema.Attribute.RichText;
    contact: Schema.Attribute.Relation<'oneToOne', 'api::contact.contact'>;
    contact_info: Schema.Attribute.Component<'contact.contact-data', false>;
    contact_invoice_number: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    deductible_vat_pct: Schema.Attribute.Decimal;
    document_concept: Schema.Attribute.String;
    documents: Schema.Attribute.Media<'images' | 'files' | 'videos', true>;
    emitted: Schema.Attribute.Date;
    irpf_paid_date: Schema.Attribute.Date;
    lines: Schema.Attribute.Component<'invoice-line.invoice-line-expenses', true>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::received-invoice.received-invoice'> &
      Schema.Attribute.Private;
    number: Schema.Attribute.Integer;
    paid: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    paid_by_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    paid_date: Schema.Attribute.Date;
    partial_payments: Schema.Attribute.JSON;
    paybefore: Schema.Attribute.Date;
    payment_method: Schema.Attribute.Relation<'oneToOne', 'api::payment-method.payment-method'>;
    project: Schema.Attribute.Relation<'manyToOne', 'api::project.project'>;
    projects: Schema.Attribute.Relation<'manyToMany', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    reimbursed_bank_account: Schema.Attribute.Relation<'oneToOne', 'api::bank-account.bank-account'>;
    reimbursed_date: Schema.Attribute.Date;
    reimbursed_in_payroll: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    reverse_charge: Schema.Attribute.Enumeration<['none', 'intracom', 'intracom_goods', 'isp', 'not_vat']>;
    reverse_charge_rate: Schema.Attribute.Decimal & Schema.Attribute.DefaultTo<21>;
    sent: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    sent_date: Schema.Attribute.Date;
    serial: Schema.Attribute.Relation<'oneToOne', 'api::serie.serie'>;
    total: Schema.Attribute.Decimal;
    total_base: Schema.Attribute.Decimal;
    total_irpf: Schema.Attribute.Decimal;
    total_vat: Schema.Attribute.Decimal;
    updatable: Schema.Attribute.Boolean;
    updatable_admin: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    vat_paid_date: Schema.Attribute.DateTime;
    vat_special: Schema.Attribute.Enumeration<
      ['none', 'reagp', 'foreign_vat', 'wrong_vat', 'not_deductible']
    >;
  };
}

export interface ApiRegionRegion extends Struct.CollectionTypeSchema {
  collectionName: 'regions';
  info: {
    displayName: 'Regions';
    pluralName: 'regions';
    singularName: 'region';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::region.region'> & Schema.Attribute.Private;
    name: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiRouteFestiveRouteFestive extends Struct.CollectionTypeSchema {
  collectionName: 'route_festives';
  info: {
    displayName: 'RouteFestive';
    pluralName: 'route-festives';
    singularName: 'route-festive';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    date: Schema.Attribute.Date;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::route-festive.route-festive'> &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    reason: Schema.Attribute.Text;
    route: Schema.Attribute.Relation<'oneToOne', 'api::route.route'>;
    substitute_date: Schema.Attribute.Date;
    substitute_route: Schema.Attribute.Relation<'manyToOne', 'api::route.route'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiRoutePickupNoticeRoutePickupNotice extends Struct.CollectionTypeSchema {
  collectionName: 'route_pickup_notices';
  info: {
    displayName: 'RoutePickupNotice';
    pluralName: 'route-pickup-notices';
    singularName: 'route-pickup-notice';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::route-pickup-notice.route-pickup-notice'> &
      Schema.Attribute.Private;
    message: Schema.Attribute.Text & Schema.Attribute.Required;
    name: Schema.Attribute.String;
    pickup: Schema.Attribute.Relation<'oneToOne', 'api::pickup.pickup'>;
    publishedAt: Schema.Attribute.DateTime;
    routes: Schema.Attribute.Relation<'manyToMany', 'api::route.route'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiRouteRateRouteRate extends Struct.CollectionTypeSchema {
  collectionName: 'route_rates';
  info: {
    displayName: 'RouteRate';
    pluralName: 'route-rates';
    singularName: 'route-rate';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    additional30: Schema.Attribute.Decimal;
    additional60: Schema.Attribute.Decimal;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    delivery_type: Schema.Attribute.Relation<'oneToOne', 'api::delivery-type.delivery-type'>;
    from10to20: Schema.Attribute.Decimal;
    from20to30: Schema.Attribute.Decimal;
    from30to40: Schema.Attribute.Decimal;
    from40to50: Schema.Attribute.Decimal;
    from50to60: Schema.Attribute.Decimal;
    less10: Schema.Attribute.Decimal;
    less15: Schema.Attribute.Decimal;
    less30: Schema.Attribute.Decimal;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::route-rate.route-rate'> &
      Schema.Attribute.Private;
    more10: Schema.Attribute.Decimal;
    name: Schema.Attribute.String;
    pickup: Schema.Attribute.Relation<'oneToOne', 'api::pickup.pickup'>;
    pickup_point: Schema.Attribute.Decimal;
    publishedAt: Schema.Attribute.DateTime;
    ratev2: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    routes: Schema.Attribute.Relation<'manyToMany', 'api::route.route'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiRouteRoute extends Struct.CollectionTypeSchema {
  collectionName: 'routes';
  info: {
    displayName: 'Route';
    pluralName: 'routes';
    singularName: 'route';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    active: Schema.Attribute.Boolean;
    afternoon: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    delivery_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    friday: Schema.Attribute.Boolean;
    is_transfer_route: Schema.Attribute.Boolean;
    is_transfer_route_date: Schema.Attribute.Enumeration<['only_same_day', 'only_previous_days']>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::route.route'> & Schema.Attribute.Private;
    monday: Schema.Attribute.Boolean;
    name: Schema.Attribute.String;
    order: Schema.Attribute.Integer;
    pickup: Schema.Attribute.Relation<'oneToOne', 'api::pickup.pickup'>;
    pickup_notices: Schema.Attribute.Relation<'manyToMany', 'api::route-pickup-notice.route-pickup-notice'>;
    project: Schema.Attribute.Relation<'oneToOne', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    route_rates: Schema.Attribute.Relation<'manyToMany', 'api::route-rate.route-rate'>;
    saturday: Schema.Attribute.Boolean;
    short_name: Schema.Attribute.String;
    sunday: Schema.Attribute.Boolean;
    thursday: Schema.Attribute.Boolean;
    time_from: Schema.Attribute.Time;
    time_from_2: Schema.Attribute.Time;
    time_to: Schema.Attribute.Time;
    time_to_2: Schema.Attribute.Time;
    transfer_pickup: Schema.Attribute.Relation<'oneToOne', 'api::pickup.pickup'>;
    tuesday: Schema.Attribute.Boolean;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    volume_discount_number_of_orders: Schema.Attribute.Integer;
    volume_discount_price: Schema.Attribute.Decimal;
    wednesday: Schema.Attribute.Boolean;
  };
}

export interface ApiSectorSector extends Struct.CollectionTypeSchema {
  collectionName: 'sectors';
  info: {
    displayName: 'Sectors';
    pluralName: 'sectors';
    singularName: 'sector';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::sector.sector'> & Schema.Attribute.Private;
    name: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiSerieSerie extends Struct.CollectionTypeSchema {
  collectionName: 'serials';
  info: {
    displayName: 'Serials';
    pluralName: 'series';
    singularName: 'serie';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    emitted_invoice_number: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    leadingZeros: Schema.Attribute.Integer;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::serie.serie'> & Schema.Attribute.Private;
    name: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    rectificative: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiSocialEntitySocialEntity extends Struct.CollectionTypeSchema {
  collectionName: 'social_entities';
  info: {
    displayName: 'Social Entity';
    pluralName: 'social-entities';
    singularName: 'social-entity';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::social-entity.social-entity'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiStartupScriptStartupScript extends Struct.CollectionTypeSchema {
  collectionName: 'startup_scripts';
  info: {
    displayName: 'Startup Scripts';
    pluralName: 'startup-scripts';
    singularName: 'startup-script';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    end: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::startup-script.startup-script'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    start: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiStrategyStrategy extends Struct.CollectionTypeSchema {
  collectionName: 'strategies';
  info: {
    displayName: 'Strategies';
    pluralName: 'strategies';
    singularName: 'strategy';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    code: Schema.Attribute.String & Schema.Attribute.Required & Schema.Attribute.Unique;
    code_name: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    description: Schema.Attribute.RichText;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::strategy.strategy'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    projects: Schema.Attribute.Relation<'manyToMany', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiTaskCommentTaskComment extends Struct.CollectionTypeSchema {
  collectionName: 'task_comments';
  info: {
    displayName: 'Task comment';
    pluralName: 'task-comments';
    singularName: 'task-comment';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    author: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::task-comment.task-comment'> &
      Schema.Attribute.Private;
    mentions: Schema.Attribute.Relation<'oneToMany', 'plugin::users-permissions.user'>;
    publishedAt: Schema.Attribute.DateTime;
    task: Schema.Attribute.Relation<'manyToOne', 'api::task.task'>;
    text: Schema.Attribute.Text & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiTaskNotificationTaskNotification extends Struct.CollectionTypeSchema {
  collectionName: 'task_notifications';
  info: {
    description: 'Pending task emails (assignments, mentions), sent by the cron after a wait';
    displayName: 'Task notification';
    pluralName: 'task-notifications';
    singularName: 'task-notification';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    actor: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    attempts: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    comment: Schema.Attribute.Relation<'oneToOne', 'api::task-comment.task-comment'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    kind: Schema.Attribute.Enumeration<['assigned', 'mention']> & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::task-notification.task-notification'> &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    recipient: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    send_after: Schema.Attribute.DateTime;
    task: Schema.Attribute.Relation<'oneToOne', 'api::task.task'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiTaskStateTaskState extends Struct.CollectionTypeSchema {
  collectionName: 'task_states';
  info: {
    displayName: 'Task State';
    pluralName: 'task-states';
    singularName: 'task-state';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::task-state.task-state'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    order: Schema.Attribute.Integer;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiTaskTemplateTaskTemplate extends Struct.CollectionTypeSchema {
  collectionName: 'task_templates';
  info: {
    displayName: 'Task template';
    pluralName: 'task-templates';
    singularName: 'task-template';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    items: Schema.Attribute.JSON;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::task-template.task-template'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiTaskTopicTaskTopic extends Struct.CollectionTypeSchema {
  collectionName: 'task_topics';
  info: {
    displayName: 'TaskTopic';
    pluralName: 'task-topics';
    singularName: 'task-topic';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::task-topic.task-topic'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    order: Schema.Attribute.Integer;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiTaskTask extends Struct.CollectionTypeSchema {
  collectionName: 'tasks';
  info: {
    displayName: 'Task';
    pluralName: 'tasks';
    singularName: 'task';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    activity_type: Schema.Attribute.Relation<'oneToOne', 'api::activity-type.activity-type'>;
    archived: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    checklist: Schema.Attribute.Component<'task.task-checklist', true>;
    created: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    day_order: Schema.Attribute.Integer;
    description: Schema.Attribute.RichText;
    documents: Schema.Attribute.Media<'images' | 'files' | 'videos', true>;
    due_date: Schema.Attribute.Date;
    estimated_hours: Schema.Attribute.Decimal;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::task.task'> & Schema.Attribute.Private;
    name: Schema.Attribute.String;
    priority: Schema.Attribute.Enumeration<['high', 'normal', 'low']> & Schema.Attribute.DefaultTo<'normal'>;
    project: Schema.Attribute.Relation<'oneToOne', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    recurrence: Schema.Attribute.Enumeration<['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']>;
    recurrence_spawned: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    start_date: Schema.Attribute.Date;
    task_comments: Schema.Attribute.Relation<'oneToMany', 'api::task-comment.task-comment'>;
    task_state: Schema.Attribute.Relation<'oneToOne', 'api::task-state.task-state'>;
    task_topic: Schema.Attribute.Relation<'manyToOne', 'api::task-topic.task-topic'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    users_permissions_users: Schema.Attribute.Relation<'manyToMany', 'plugin::users-permissions.user'>;
  };
}

export interface ApiTicketTicket extends Struct.CollectionTypeSchema {
  collectionName: 'tickets';
  info: {
    displayName: 'Tickets';
    pluralName: 'tickets';
    singularName: 'ticket';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    code: Schema.Attribute.String;
    comments: Schema.Attribute.RichText;
    contact: Schema.Attribute.Relation<'oneToOne', 'api::contact.contact'>;
    contact_invoice_number: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    documents: Schema.Attribute.Media<'images' | 'files' | 'videos', true>;
    emitted: Schema.Attribute.Date;
    lines: Schema.Attribute.Component<'invoice-line.ticket-line', true>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::ticket.ticket'> & Schema.Attribute.Private;
    number: Schema.Attribute.Integer;
    paid: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    paid_date: Schema.Attribute.Date;
    paybefore: Schema.Attribute.Date;
    payment_method: Schema.Attribute.Relation<'oneToOne', 'api::payment-method.payment-method'>;
    project: Schema.Attribute.Relation<'manyToOne', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    sent: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    sent_date: Schema.Attribute.Date;
    serial: Schema.Attribute.Relation<'oneToOne', 'api::serie.serie'>;
    total: Schema.Attribute.Decimal;
    total_base: Schema.Attribute.Decimal;
    total_irpf: Schema.Attribute.Decimal;
    total_vat: Schema.Attribute.Decimal;
    updatable: Schema.Attribute.Boolean;
    updatable_admin: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    users_permissions_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
  };
}

export interface ApiTimeCounterTimeCounter extends Struct.CollectionTypeSchema {
  collectionName: 'time_counters';
  info: {
    displayName: 'Time Counter';
    pluralName: 'time-counters';
    singularName: 'time-counter';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    activity_type: Schema.Attribute.Relation<'manyToOne', 'api::activity-type.activity-type'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    dedication_type: Schema.Attribute.Relation<'manyToOne', 'api::dedication-type.dedication-type'>;
    description: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::time-counter.time-counter'> &
      Schema.Attribute.Private;
    project: Schema.Attribute.Relation<'oneToOne', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    start: Schema.Attribute.DateTime;
    task: Schema.Attribute.Relation<'manyToOne', 'api::task.task'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    users_permissions_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
  };
}

export interface ApiTreasuryValidationTreasuryValidation extends Struct.CollectionTypeSchema {
  collectionName: 'treasury_validations';
  info: {
    description: 'Track validated treasury movements';
    displayName: 'Treasury Validation';
    pluralName: 'treasury-validations';
    singularName: 'treasury-validation';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    bank_movement: Schema.Attribute.Relation<'manyToOne', 'api::bank-movement.bank-movement'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    entity_id: Schema.Attribute.Integer & Schema.Attribute.Required;
    entity_type: Schema.Attribute.Enumeration<
      [
        'emitted-invoices',
        'received-invoices',
        'received-incomes',
        'received-expenses',
        'payrolls',
        'treasuries',
      ]
    > &
      Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::treasury-validation.treasury-validation'> &
      Schema.Attribute.Private;
    notes: Schema.Attribute.Text;
    publishedAt: Schema.Attribute.DateTime;
    settlement: Schema.Attribute.JSON;
    sub_type: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    validated_by: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
  };
}

export interface ApiTreasuryTreasury extends Struct.CollectionTypeSchema {
  collectionName: 'treasuries';
  info: {
    displayName: 'Treasury Annotations';
    pluralName: 'treasuries';
    singularName: 'treasury';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    balance: Schema.Attribute.Decimal;
    bank_account: Schema.Attribute.Relation<'oneToOne', 'api::bank-account.bank-account'>;
    capital_contribution_id: Schema.Attribute.Integer;
    comment: Schema.Attribute.String;
    contact: Schema.Attribute.Relation<'manyToOne', 'api::contact.contact'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    date: Schema.Attribute.Date;
    is_real_balance: Schema.Attribute.Boolean;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::treasury.treasury'> &
      Schema.Attribute.Private;
    project: Schema.Attribute.Relation<'manyToOne', 'api::project.project'>;
    publishedAt: Schema.Attribute.DateTime;
    total: Schema.Attribute.Decimal;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiUserFestiveUserFestive extends Struct.CollectionTypeSchema {
  collectionName: 'user_festives';
  info: {
    displayName: 'User Festive';
    pluralName: 'user-festives';
    singularName: 'user-festive';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    festive_type: Schema.Attribute.Relation<'oneToOne', 'api::festive-type.festive-type'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::user-festive.user-festive'> &
      Schema.Attribute.Private;
    max: Schema.Attribute.Integer;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    users_permissions_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    year: Schema.Attribute.Relation<'oneToOne', 'api::year.year'>;
  };
}

export interface ApiVatReturnVatReturn extends Struct.CollectionTypeSchema {
  collectionName: 'vat_returns';
  info: {
    description: 'IVA \u203A Models 303 i 390: a return marked as filed, with its boxes and documents as they were';
    displayName: 'VAT return';
    pluralName: 'vat-returns';
    singularName: 'vat-return';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    boxes: Schema.Attribute.JSON;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    declaration_type: Schema.Attribute.String;
    documents: Schema.Attribute.JSON;
    filed_by: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    filed_date: Schema.Attribute.Date;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::vat-return.vat-return'> &
      Schema.Attribute.Private;
    model: Schema.Attribute.String & Schema.Attribute.Required;
    notes: Schema.Attribute.Text;
    period: Schema.Attribute.String & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    receipt: Schema.Attribute.String;
    receipt_file: Schema.Attribute.Media<'files'>;
    result: Schema.Attribute.Decimal;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    year: Schema.Attribute.Integer & Schema.Attribute.Required;
  };
}

export interface ApiVatTypeVatType extends Struct.CollectionTypeSchema {
  collectionName: 'vat_types';
  info: {
    displayName: 'VatType';
    pluralName: 'vat-types';
    singularName: 'vat-type';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::vat-type.vat-type'> &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    value: Schema.Attribute.Integer;
  };
}

export interface ApiVerifactuChainVerifactuChain extends Struct.CollectionTypeSchema {
  collectionName: 'verifactu_chains';
  info: {
    displayName: 'Verifactu Chain';
    pluralName: 'verifactu-chains';
    singularName: 'verifactu-chain';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    actions: Schema.Attribute.Enumeration<['none', 'replacement']>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    emitted_invoice: Schema.Attribute.Relation<'oneToOne', 'api::emitted-invoice.emitted-invoice'>;
    hash: Schema.Attribute.String;
    invoice_json: Schema.Attribute.Text;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::verifactu-chain.verifactu-chain'> &
      Schema.Attribute.Private;
    mode: Schema.Attribute.Enumeration<['test', 'real']>;
    publishedAt: Schema.Attribute.DateTime;
    qr: Schema.Attribute.Text;
    request_url: Schema.Attribute.String;
    response_text: Schema.Attribute.Text;
    state: Schema.Attribute.Enumeration<['pending', 'ok', 'ko', 'okwitherrors']> &
      Schema.Attribute.DefaultTo<'pending'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    users_permissions_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
    xml: Schema.Attribute.Text;
  };
}

export interface ApiVerifactuDeclarationVerifactuDeclaration extends Struct.CollectionTypeSchema {
  collectionName: 'verifactu_declarations';
  info: {
    displayName: 'VerifactuDeclaration';
    pluralName: 'verifactu-declarations';
    singularName: 'verifactu-declaration';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::verifactu-declaration.verifactu-declaration'
    > &
      Schema.Attribute.Private;
    pdf: Schema.Attribute.Media<'files'>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    url: Schema.Attribute.String;
    version: Schema.Attribute.String;
  };
}

export interface ApiVerifactuVerifactu extends Struct.SingleTypeSchema {
  collectionName: 'verifactus';
  info: {
    displayName: 'Verifactu';
    pluralName: 'verifactu-setting';
    singularName: 'verifactu';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    certificate: Schema.Attribute.Media<'files'>;
    certificate_password: Schema.Attribute.String & Schema.Attribute.Private;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::verifactu.verifactu'> &
      Schema.Attribute.Private;
    mode: Schema.Attribute.Enumeration<['no', 'test', 'real']>;
    publishedAt: Schema.Attribute.DateTime;
    software_address: Schema.Attribute.String;
    software_date: Schema.Attribute.String;
    software_developerIrsId: Schema.Attribute.String;
    software_developerName: Schema.Attribute.String;
    software_id: Schema.Attribute.String;
    software_location: Schema.Attribute.String;
    software_name: Schema.Attribute.String;
    software_number: Schema.Attribute.String;
    software_useCurrentMulti: Schema.Attribute.Boolean;
    software_useMulti: Schema.Attribute.Boolean;
    software_useOnlyVerifactu: Schema.Attribute.Boolean;
    software_version: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiWorkScheduleWorkSchedule extends Struct.CollectionTypeSchema {
  collectionName: 'work_schedules';
  info: {
    displayName: 'Work Schedule';
    pluralName: 'work-schedules';
    singularName: 'work-schedule';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    hours: Schema.Attribute.Decimal &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          max: 24;
          min: 1;
        },
        number
      >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::work-schedule.work-schedule'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface ApiWorkdayLogWorkdayLog extends Struct.CollectionTypeSchema {
  collectionName: 'workday_logs';
  info: {
    displayName: 'Workday Log';
    pluralName: 'workday-logs';
    singularName: 'workday-log';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    activity: Schema.Attribute.Relation<'oneToOne', 'api::activity.activity'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    date: Schema.Attribute.Date;
    hour_in: Schema.Attribute.Time;
    hour_out: Schema.Attribute.Time;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::workday-log.workday-log'> &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    uid_ical: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    users_permissions_user: Schema.Attribute.Relation<'oneToOne', 'plugin::users-permissions.user'>;
  };
}

export interface ApiYearYear extends Struct.CollectionTypeSchema {
  collectionName: 'years';
  info: {
    displayName: 'Years';
    pluralName: 'years';
    singularName: 'year';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    deductible_vat_pct: Schema.Attribute.Decimal & Schema.Attribute.DefaultTo<100>;
    final_deductible_vat_pct: Schema.Attribute.Decimal;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::year.year'> & Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    working_hours: Schema.Attribute.Decimal;
    year: Schema.Attribute.Integer;
  };
}

export interface PluginContentReleasesRelease extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_releases';
  info: {
    displayName: 'Release';
    pluralName: 'releases';
    singularName: 'release';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    actions: Schema.Attribute.Relation<'oneToMany', 'plugin::content-releases.release-action'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'plugin::content-releases.release'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    releasedAt: Schema.Attribute.DateTime;
    scheduledAt: Schema.Attribute.DateTime;
    status: Schema.Attribute.Enumeration<['ready', 'blocked', 'failed', 'done', 'empty']> &
      Schema.Attribute.Required;
    timezone: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface PluginContentReleasesReleaseAction extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_release_actions';
  info: {
    displayName: 'Release Action';
    pluralName: 'release-actions';
    singularName: 'release-action';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    contentType: Schema.Attribute.String & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    entryDocumentId: Schema.Attribute.String;
    isEntryValid: Schema.Attribute.Boolean;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'plugin::content-releases.release-action'> &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    release: Schema.Attribute.Relation<'manyToOne', 'plugin::content-releases.release'>;
    type: Schema.Attribute.Enumeration<['publish', 'unpublish']> & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface PluginI18NLocale extends Struct.CollectionTypeSchema {
  collectionName: 'i18n_locale';
  info: {
    collectionName: 'locales';
    description: '';
    displayName: 'Locale';
    pluralName: 'locales';
    singularName: 'locale';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    code: Schema.Attribute.String & Schema.Attribute.Unique;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'plugin::i18n.locale'> & Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.SetMinMax<
        {
          max: 50;
          min: 1;
        },
        number
      >;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface PluginReviewWorkflowsWorkflow extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_workflows';
  info: {
    description: '';
    displayName: 'Workflow';
    name: 'Workflow';
    pluralName: 'workflows';
    singularName: 'workflow';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    contentTypes: Schema.Attribute.JSON & Schema.Attribute.Required & Schema.Attribute.DefaultTo<'[]'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'plugin::review-workflows.workflow'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required & Schema.Attribute.Unique;
    publishedAt: Schema.Attribute.DateTime;
    stageRequiredToPublish: Schema.Attribute.Relation<'oneToOne', 'plugin::review-workflows.workflow-stage'>;
    stages: Schema.Attribute.Relation<'oneToMany', 'plugin::review-workflows.workflow-stage'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface PluginReviewWorkflowsWorkflowStage extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_workflows_stages';
  info: {
    description: '';
    displayName: 'Stages';
    name: 'Workflow Stage';
    pluralName: 'workflow-stages';
    singularName: 'workflow-stage';
  };
  options: {
    draftAndPublish: false;
    version: '1.1.0';
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    color: Schema.Attribute.String & Schema.Attribute.DefaultTo<'#4945FF'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'plugin::review-workflows.workflow-stage'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    permissions: Schema.Attribute.Relation<'manyToMany', 'admin::permission'>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    workflow: Schema.Attribute.Relation<'manyToOne', 'plugin::review-workflows.workflow'>;
  };
}

export interface PluginUploadFile extends Struct.CollectionTypeSchema {
  collectionName: 'files';
  info: {
    description: '';
    displayName: 'File';
    pluralName: 'files';
    singularName: 'file';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    alternativeText: Schema.Attribute.Text;
    caption: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    ext: Schema.Attribute.String;
    focalPoint: Schema.Attribute.JSON;
    folder: Schema.Attribute.Relation<'manyToOne', 'plugin::upload.folder'> & Schema.Attribute.Private;
    folderPath: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    formats: Schema.Attribute.JSON;
    hash: Schema.Attribute.String & Schema.Attribute.Required;
    height: Schema.Attribute.Integer;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'plugin::upload.file'> & Schema.Attribute.Private;
    mime: Schema.Attribute.String & Schema.Attribute.Required;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    previewUrl: Schema.Attribute.Text;
    provider: Schema.Attribute.String & Schema.Attribute.Required;
    provider_metadata: Schema.Attribute.JSON;
    publishedAt: Schema.Attribute.DateTime;
    related: Schema.Attribute.Relation<'morphToMany'>;
    size: Schema.Attribute.Decimal & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    url: Schema.Attribute.Text & Schema.Attribute.Required;
    width: Schema.Attribute.Integer;
  };
}

export interface PluginUploadFolder extends Struct.CollectionTypeSchema {
  collectionName: 'upload_folders';
  info: {
    displayName: 'Folder';
    pluralName: 'folders';
    singularName: 'folder';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    children: Schema.Attribute.Relation<'oneToMany', 'plugin::upload.folder'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    files: Schema.Attribute.Relation<'oneToMany', 'plugin::upload.file'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'plugin::upload.folder'> & Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    parent: Schema.Attribute.Relation<'manyToOne', 'plugin::upload.folder'>;
    path: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    pathId: Schema.Attribute.Integer & Schema.Attribute.Required & Schema.Attribute.Unique;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface PluginUsersPermissionsPermission extends Struct.CollectionTypeSchema {
  collectionName: 'up_permissions';
  info: {
    description: '';
    displayName: 'Permission';
    name: 'permission';
    pluralName: 'permissions';
    singularName: 'permission';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    action: Schema.Attribute.String & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'plugin::users-permissions.permission'> &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    role: Schema.Attribute.Relation<'manyToOne', 'plugin::users-permissions.role'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
  };
}

export interface PluginUsersPermissionsRole extends Struct.CollectionTypeSchema {
  collectionName: 'up_roles';
  info: {
    description: '';
    displayName: 'Role';
    name: 'role';
    pluralName: 'roles';
    singularName: 'role';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    description: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'plugin::users-permissions.role'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 3;
      }>;
    permissions: Schema.Attribute.Relation<'oneToMany', 'plugin::users-permissions.permission'>;
    publishedAt: Schema.Attribute.DateTime;
    type: Schema.Attribute.String & Schema.Attribute.Unique;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    users: Schema.Attribute.Relation<'oneToMany', 'plugin::users-permissions.user'>;
  };
}

export interface PluginUsersPermissionsUser extends Struct.CollectionTypeSchema {
  collectionName: 'users-permissions_user';
  info: {
    displayName: 'user';
    pluralName: 'users';
    singularName: 'user';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    blocked: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    confirmationToken: Schema.Attribute.String & Schema.Attribute.Private;
    confirmed: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    cost_by_hour: Schema.Attribute.Decimal;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    daily_dedications: Schema.Attribute.Relation<'oneToMany', 'api::daily-dedication.daily-dedication'>;
    default_pickup: Schema.Attribute.Relation<'manyToOne', 'api::pickup.pickup'> & Schema.Attribute.Private;
    display_name: Schema.Attribute.String;
    email: Schema.Attribute.Email &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 6;
      }>;
    excel_decimal: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 1;
      }>;
    fullname: Schema.Attribute.String;
    hidden: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    home: Schema.Attribute.JSON & Schema.Attribute.Private;
    ical: Schema.Attribute.String;
    identity_number: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'plugin::users-permissions.user'> &
      Schema.Attribute.Private;
    monthly_salary: Schema.Attribute.Decimal;
    monthly_tax: Schema.Attribute.Decimal;
    multidelivery_discount: Schema.Attribute.Boolean;
    naf: Schema.Attribute.String;
    password: Schema.Attribute.Password &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 6;
      }>;
    permissions: Schema.Attribute.Component<'permissions.application-permission', true>;
    provider: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    reset_password_requested_at: Schema.Attribute.DateTime & Schema.Attribute.Private;
    resetPasswordToken: Schema.Attribute.String & Schema.Attribute.Private;
    role: Schema.Attribute.Relation<'manyToOne', 'plugin::users-permissions.role'>;
    tasks: Schema.Attribute.Relation<'manyToMany', 'api::task.task'>;
    tours: Schema.Attribute.JSON & Schema.Attribute.Private;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> & Schema.Attribute.Private;
    username: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 3;
      }>;
  };
}

declare module '@strapi/strapi' {
  export namespace Public {
    export interface ContentTypeSchemas {
      'admin::api-token': AdminApiToken;
      'admin::api-token-permission': AdminApiTokenPermission;
      'admin::permission': AdminPermission;
      'admin::role': AdminRole;
      'admin::session': AdminSession;
      'admin::transfer-token': AdminTransferToken;
      'admin::transfer-token-permission': AdminTransferTokenPermission;
      'admin::user': AdminUser;
      'api::activity-type.activity-type': ApiActivityTypeActivityType;
      'api::activity.activity': ApiActivityActivity;
      'api::auto-invoicing-run.auto-invoicing-run': ApiAutoInvoicingRunAutoInvoicingRun;
      'api::bank-account.bank-account': ApiBankAccountBankAccount;
      'api::bank-import.bank-import': ApiBankImportBankImport;
      'api::bank-movement.bank-movement': ApiBankMovementBankMovement;
      'api::bank-rule.bank-rule': ApiBankRuleBankRule;
      'api::city-route.city-route': ApiCityRouteCityRoute;
      'api::city.city': ApiCityCity;
      'api::commercial-impulse.commercial-impulse': ApiCommercialImpulseCommercialImpulse;
      'api::config.config': ApiConfigConfig;
      'api::contact-type.contact-type': ApiContactTypeContactType;
      'api::contact.contact': ApiContactContact;
      'api::daily-dedication.daily-dedication': ApiDailyDedicationDailyDedication;
      'api::dedication-type.dedication-type': ApiDedicationTypeDedicationType;
      'api::delivery-point-request.delivery-point-request': ApiDeliveryPointRequestDeliveryPointRequest;
      'api::delivery-type.delivery-type': ApiDeliveryTypeDeliveryType;
      'api::diet.diet': ApiDietDiet;
      'api::document-change-log.document-change-log': ApiDocumentChangeLogDocumentChangeLog;
      'api::document-type.document-type': ApiDocumentTypeDocumentType;
      'api::emitted-grant.emitted-grant': ApiEmittedGrantEmittedGrant;
      'api::emitted-invoice.emitted-invoice': ApiEmittedInvoiceEmittedInvoice;
      'api::energy.energy-coefficient': ApiEnergyEnergyCoefficient;
      'api::energy.energy-installation': ApiEnergyEnergyInstallation;
      'api::energy.energy-supply': ApiEnergyEnergySupply;
      'api::estimated-hour.estimated-hour': ApiEstimatedHourEstimatedHour;
      'api::expense-type.expense-type': ApiExpenseTypeExpenseType;
      'api::face-queue.face-queue': ApiFaceQueueFaceQueue;
      'api::festive-type.festive-type': ApiFestiveTypeFestiveType;
      'api::festive.festive': ApiFestiveFestive;
      'api::form-submission.form-submission': ApiFormSubmissionFormSubmission;
      'api::home-menu.home-menu': ApiHomeMenuHomeMenu;
      'api::incidence-category.incidence-category': ApiIncidenceCategoryIncidenceCategory;
      'api::incidence.incidence': ApiIncidenceIncidence;
      'api::income-type.income-type': ApiIncomeTypeIncomeType;
      'api::integration.api-key': ApiIntegrationApiKey;
      'api::integration.integration-ref': ApiIntegrationIntegrationRef;
      'api::invoice-inbox.invoice-inbox': ApiInvoiceInboxInvoiceInbox;
      'api::justification.justification': ApiJustificationJustification;
      'api::kanban-view.kanban-view': ApiKanbanViewKanbanView;
      'api::legal-form.legal-form': ApiLegalFormLegalForm;
      'api::logo.logo': ApiLogoLogo;
      'api::me.me': ApiMeMe;
      'api::member-notice.member-notice': ApiMemberNoticeMemberNotice;
      'api::month.month': ApiMonthMonth;
      'api::notification.notification': ApiNotificationNotification;
      'api::order.order': ApiOrderOrder;
      'api::orders-import.orders-import': ApiOrdersImportOrdersImport;
      'api::payment-method.payment-method': ApiPaymentMethodPaymentMethod;
      'api::payroll.payroll': ApiPayrollPayroll;
      'api::phase-expense.phase-expense': ApiPhaseExpensePhaseExpense;
      'api::phase-income.phase-income': ApiPhaseIncomePhaseIncome;
      'api::pickup.pickup': ApiPickupPickup;
      'api::pivot-table-view.pivot-table-view': ApiPivotTableViewPivotTableView;
      'api::point-route.point-route': ApiPointRoutePointRoute;
      'api::product.product': ApiProductProduct;
      'api::project-document.project-document': ApiProjectDocumentProjectDocument;
      'api::project-likelihood.project-likelihood': ApiProjectLikelihoodProjectLikelihood;
      'api::project-original-phase.project-original-phase': ApiProjectOriginalPhaseProjectOriginalPhase;
      'api::project-phase.project-phase': ApiProjectPhaseProjectPhase;
      'api::project-scope.project-scope': ApiProjectScopeProjectScope;
      'api::project-serie.project-serie': ApiProjectSerieProjectSerie;
      'api::project-state.project-state': ApiProjectStateProjectState;
      'api::project-type.project-type': ApiProjectTypeProjectType;
      'api::project.project': ApiProjectProject;
      'api::quote.quote': ApiQuoteQuote;
      'api::received-expense.received-expense': ApiReceivedExpenseReceivedExpense;
      'api::received-grant.received-grant': ApiReceivedGrantReceivedGrant;
      'api::received-income.received-income': ApiReceivedIncomeReceivedIncome;
      'api::received-invoice.received-invoice': ApiReceivedInvoiceReceivedInvoice;
      'api::region.region': ApiRegionRegion;
      'api::route-festive.route-festive': ApiRouteFestiveRouteFestive;
      'api::route-pickup-notice.route-pickup-notice': ApiRoutePickupNoticeRoutePickupNotice;
      'api::route-rate.route-rate': ApiRouteRateRouteRate;
      'api::route.route': ApiRouteRoute;
      'api::sector.sector': ApiSectorSector;
      'api::serie.serie': ApiSerieSerie;
      'api::social-entity.social-entity': ApiSocialEntitySocialEntity;
      'api::startup-script.startup-script': ApiStartupScriptStartupScript;
      'api::strategy.strategy': ApiStrategyStrategy;
      'api::task-comment.task-comment': ApiTaskCommentTaskComment;
      'api::task-notification.task-notification': ApiTaskNotificationTaskNotification;
      'api::task-state.task-state': ApiTaskStateTaskState;
      'api::task-template.task-template': ApiTaskTemplateTaskTemplate;
      'api::task-topic.task-topic': ApiTaskTopicTaskTopic;
      'api::task.task': ApiTaskTask;
      'api::ticket.ticket': ApiTicketTicket;
      'api::time-counter.time-counter': ApiTimeCounterTimeCounter;
      'api::treasury-validation.treasury-validation': ApiTreasuryValidationTreasuryValidation;
      'api::treasury.treasury': ApiTreasuryTreasury;
      'api::user-festive.user-festive': ApiUserFestiveUserFestive;
      'api::vat-return.vat-return': ApiVatReturnVatReturn;
      'api::vat-type.vat-type': ApiVatTypeVatType;
      'api::verifactu-chain.verifactu-chain': ApiVerifactuChainVerifactuChain;
      'api::verifactu-declaration.verifactu-declaration': ApiVerifactuDeclarationVerifactuDeclaration;
      'api::verifactu.verifactu': ApiVerifactuVerifactu;
      'api::work-schedule.work-schedule': ApiWorkScheduleWorkSchedule;
      'api::workday-log.workday-log': ApiWorkdayLogWorkdayLog;
      'api::year.year': ApiYearYear;
      'plugin::content-releases.release': PluginContentReleasesRelease;
      'plugin::content-releases.release-action': PluginContentReleasesReleaseAction;
      'plugin::i18n.locale': PluginI18NLocale;
      'plugin::review-workflows.workflow': PluginReviewWorkflowsWorkflow;
      'plugin::review-workflows.workflow-stage': PluginReviewWorkflowsWorkflowStage;
      'plugin::upload.file': PluginUploadFile;
      'plugin::upload.folder': PluginUploadFolder;
      'plugin::users-permissions.permission': PluginUsersPermissionsPermission;
      'plugin::users-permissions.role': PluginUsersPermissionsRole;
      'plugin::users-permissions.user': PluginUsersPermissionsUser;
    }
  }
}
