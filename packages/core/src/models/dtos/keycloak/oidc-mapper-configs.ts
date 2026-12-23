import { defineMapper, flag, text } from './protocol-mapper-config.js';

export const oidcAllowedOriginsMapper = defineMapper('openid-connect', 'oidc-allowed-origins-mapper', {
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    introspectionTokenClaim: flag('introspection.token.claim', true),
});

export const oidcAudienceMapper = defineMapper('openid-connect', 'oidc-audience-mapper', {
    includedClientAudience: text('included.client.audience'),
    includedCustomAudience: text('included.custom.audience'),
    idTokenClaim: flag('id.token.claim', false),
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    introspectionTokenClaim: flag('introspection.token.claim', true),
});

export const oidcAudienceResolveMapper = defineMapper('openid-connect', 'oidc-audience-resolve-mapper', {
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    introspectionTokenClaim: flag('introspection.token.claim', true),
});

export const oidcAcrMapper = defineMapper('openid-connect', 'oidc-acr-mapper', {
    idTokenClaim: flag('id.token.claim', true),
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    introspectionTokenClaim: flag('introspection.token.claim', true),
});

export const oidcAmrMapper = defineMapper('openid-connect', 'oidc-amr-mapper', {
    idTokenClaim: flag('id.token.claim', true),
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
});

export const oidcClaimsParamTokenMapper = defineMapper('openid-connect', 'oidc-claims-param-token-mapper', {
    idTokenClaim: flag('id.token.claim', true),
    userinfoTokenClaim: flag('userinfo.token.claim', true),
});

export const oidcClaimsParamValueIdtokenMapper = defineMapper('openid-connect', 'oidc-claims-param-value-idtoken-mapper', {
    claimName: text('claim.name'),
    idTokenClaim: flag('id.token.claim', true),
});

export const oidcGroupMembershipMapper = defineMapper('openid-connect', 'oidc-group-membership-mapper', {
    claimName: text('claim.name'),
    fullPath: flag('full.path', true),
    idTokenClaim: flag('id.token.claim', true),
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    userinfoTokenClaim: flag('userinfo.token.claim', true),
    introspectionTokenClaim: flag('introspection.token.claim', true),
});

export const oidcHardcodedRoleMapper = defineMapper('openid-connect', 'oidc-hardcoded-role-mapper', {
    role: text('role'),
});

export const oidcHardcodedClaimMapper = defineMapper('openid-connect', 'oidc-hardcoded-claim-mapper', {
    claimName: text('claim.name'),
    claimValue: text('claim.value'),
    jsonTypeLabel: text('jsonType.label'),
    idTokenClaim: flag('id.token.claim', true),
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    userinfoTokenClaim: flag('userinfo.token.claim', true),
    accessTokenResponseClaim: flag('access.tokenResponse.claim', false),
    introspectionTokenClaim: flag('introspection.token.claim', true),
});

export const oidcNonceBackwardsCompatibleMapper = defineMapper('openid-connect', 'oidc-nonce-backwards-compatible-mapper', {});

export const oidcOrganizationGroupMembershipMapper = defineMapper('openid-connect', 'oidc-organization-group-membership-mapper', {
    idTokenClaim: flag('id.token.claim', true),
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    userinfoTokenClaim: flag('userinfo.token.claim', true),
    introspectionTokenClaim: flag('introspection.token.claim', true),
    addGroupRoleMappings: flag('addGroupRoleMappings', false),
});

export const oidcOrganizationMembershipMapper = defineMapper('openid-connect', 'oidc-organization-membership-mapper', {
    claimName: text('claim.name'),
    idTokenClaim: flag('id.token.claim', true),
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    userinfoTokenClaim: flag('userinfo.token.claim', true),
    introspectionTokenClaim: flag('introspection.token.claim', true),
    jsonTypeLabel: text('jsonType.label', 'String'),
    multivalued: flag('multivalued', true),
    addOrganizationAttributes: flag('addOrganizationAttributes', false),
    addOrganizationId: flag('addOrganizationId', false),
    addOrganizationDomain: flag('addOrganizationDomain', false),
});

export const oidcSha256PairwiseSubMapper = defineMapper('openid-connect', 'oidc-sha256-pairwise-sub-mapper', {
    sectorIdentifierUri: text('sectorIdentifierUri'),
    pairwiseSubAlgorithmSalt: text('pairwiseSubAlgorithmSalt'),
});

export const oidcParameterizedScopeAudienceMapper = defineMapper('openid-connect', 'oidc-parameterized-scope-audience-mapper', {
    idTokenClaim: flag('id.token.claim', true),
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    introspectionTokenClaim: flag('introspection.token.claim', true),
});

export const oidcParameterizedScopeClientSubMapper = defineMapper('openid-connect', 'oidc-parameterized-scope-client-sub-mapper', {
    idTokenClaim: flag('id.token.claim', true),
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    introspectionTokenClaim: flag('introspection.token.claim', true),
});

export const oidcParameterizedScopeMapper = defineMapper('openid-connect', 'oidc-parameterized-scope-mapper', {
    claimName: text('claim.name'),
    jsonTypeLabel: text('jsonType.label'),
    idTokenClaim: flag('id.token.claim', true),
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    introspectionTokenClaim: flag('introspection.token.claim', true),
});

export const oidcParameterizedScopeUserPropertyMapper = defineMapper('openid-connect', 'oidc-parameterized-scope-user-property-mapper', {
    userAttribute: text('user.attribute'),
    claimName: text('claim.name'),
    jsonTypeLabel: text('jsonType.label'),
    idTokenClaim: flag('id.token.claim', true),
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    introspectionTokenClaim: flag('introspection.token.claim', true),
});

export const oidcRoleNameMapper = defineMapper('openid-connect', 'oidc-role-name-mapper', {
    role: text('role'),
    newRoleName: text('new.role.name'),
});

export const oidcSessionStateMapper = defineMapper('openid-connect', 'oidc-session-state-mapper', {
    idTokenClaim: flag('id.token.claim', true),
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    userinfoTokenClaim: flag('userinfo.token.claim', true),
    introspectionTokenClaim: flag('introspection.token.claim', true),
});

export const oidcSubMapper = defineMapper('openid-connect', 'oidc-sub-mapper', {
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    introspectionTokenClaim: flag('introspection.token.claim', true),
});

export const oidcAddressMapper = defineMapper('openid-connect', 'oidc-address-mapper', {
    idTokenClaim: flag('id.token.claim', true),
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    userinfoTokenClaim: flag('userinfo.token.claim', true),
    introspectionTokenClaim: flag('introspection.token.claim', true),
    userAttributeStreet: text('user.attribute.street', 'street'),
    userAttributeLocality: text('user.attribute.locality', 'locality'),
    userAttributeRegion: text('user.attribute.region', 'region'),
    userAttributePostalCode: text('user.attribute.postal_code', 'postal_code'),
    userAttributeCountry: text('user.attribute.country', 'country'),
    userAttributeFormatted: text('user.attribute.formatted', 'formatted'),
});

export const oidcUsermodelAttributeMapper = defineMapper('openid-connect', 'oidc-usermodel-attribute-mapper', {
    userAttribute: text('user.attribute'),
    claimName: text('claim.name'),
    jsonTypeLabel: text('jsonType.label'),
    idTokenClaim: flag('id.token.claim', true),
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    userinfoTokenClaim: flag('userinfo.token.claim', true),
    introspectionTokenClaim: flag('introspection.token.claim', true),
    multivalued: flag('multivalued'),
    aggregateAttrs: flag('aggregate.attrs'),
});

export const oidcUsermodelClientRoleMapper = defineMapper('openid-connect', 'oidc-usermodel-client-role-mapper', {
    usermodelClientRoleMappingClientId: text('usermodel.clientRoleMapping.clientId'),
    usermodelClientRoleMappingRolePrefix: text('usermodel.clientRoleMapping.rolePrefix'),
    multivalued: flag('multivalued', true),
    claimName: text('claim.name'),
    jsonTypeLabel: text('jsonType.label'),
    idTokenClaim: flag('id.token.claim', true),
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    userinfoTokenClaim: flag('userinfo.token.claim', true),
    introspectionTokenClaim: flag('introspection.token.claim', true),
});

export const oidcUsermodelPropertyMapper = defineMapper('openid-connect', 'oidc-usermodel-property-mapper', {
    userAttribute: text('user.attribute'),
    claimName: text('claim.name'),
    jsonTypeLabel: text('jsonType.label'),
    idTokenClaim: flag('id.token.claim', true),
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    userinfoTokenClaim: flag('userinfo.token.claim', true),
    introspectionTokenClaim: flag('introspection.token.claim', true),
});

export const oidcUsermodelRealmRoleMapper = defineMapper('openid-connect', 'oidc-usermodel-realm-role-mapper', {
    usermodelRealmRoleMappingRolePrefix: text('usermodel.realmRoleMapping.rolePrefix'),
    multivalued: flag('multivalued', true),
    claimName: text('claim.name'),
    jsonTypeLabel: text('jsonType.label'),
    idTokenClaim: flag('id.token.claim', true),
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    userinfoTokenClaim: flag('userinfo.token.claim', true),
    introspectionTokenClaim: flag('introspection.token.claim', true),
});

export const oidcUsersessionmodelNoteMapper = defineMapper('openid-connect', 'oidc-usersessionmodel-note-mapper', {
    userSessionNote: text('user.session.note'),
    claimName: text('claim.name'),
    jsonTypeLabel: text('jsonType.label'),
    idTokenClaim: flag('id.token.claim', true),
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    userinfoTokenClaim: flag('userinfo.token.claim', true),
    accessTokenResponseClaim: flag('access.tokenResponse.claim', false),
    introspectionTokenClaim: flag('introspection.token.claim', true),
});

export const oidcFullNameMapper = defineMapper('openid-connect', 'oidc-full-name-mapper', {
    idTokenClaim: flag('id.token.claim', true),
    accessTokenClaim: flag('access.token.claim', true),
    lightweightClaim: flag('lightweight.claim', false),
    userinfoTokenClaim: flag('userinfo.token.claim', true),
    introspectionTokenClaim: flag('introspection.token.claim', true),
});
