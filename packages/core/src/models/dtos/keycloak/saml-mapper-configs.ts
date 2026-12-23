import { defineMapper, flag, text } from './protocol-mapper-config.js';

export const samlAudienceMapper = defineMapper('saml', 'saml-audience-mapper', {
    includedClientAudience: text('included.client.audience'),
    includedCustomAudience: text('included.custom.audience'),
});

export const samlAudienceResolveMapper = defineMapper('saml', 'saml-audience-resolve-mapper', {});

export const samlAuthnContextClassRefMapper = defineMapper('saml', 'saml-authn-context-class-ref-mapper', {});

export const samlGroupMembershipMapper = defineMapper('saml', 'saml-group-membership-mapper', {
    attributeName: text('attribute.name', 'member'),
    friendlyName: text('friendly.name'),
    attributeNameformat: text('attribute.nameformat'),
    single: flag('single', true),
    fullPath: flag('full.path', true),
});

export const samlHardcodeAttributeMapper = defineMapper('saml', 'saml-hardcode-attribute-mapper', {
    friendlyName: text('friendly.name'),
    attributeName: text('attribute.name'),
    attributeNameformat: text('attribute.nameformat'),
    attributeValue: text('attribute.value'),
});

export const samlHardcodeRoleMapper = defineMapper('saml', 'saml-hardcode-role-mapper', {
    role: text('role'),
});

export const samlOrganizationGroupMembershipMapper = defineMapper('saml', 'saml-organization-group-membership-mapper', {
    addGroupRoleMappings: flag('addGroupRoleMappings', false),
});

export const samlOrganizationMembershipMapper = defineMapper('saml', 'saml-organization-membership-mapper', {});

export const samlUserAttributeMapper = defineMapper('saml', 'saml-user-attribute-mapper', {
    userAttribute: text('user.attribute'),
    friendlyName: text('friendly.name'),
    attributeName: text('attribute.name'),
    attributeNameformat: text('attribute.nameformat'),
    aggregateAttrs: flag('aggregate.attrs'),
});

export const samlUserPropertyMapper = defineMapper('saml', 'saml-user-property-mapper', {
    userAttribute: text('user.attribute'),
    friendlyName: text('friendly.name'),
    attributeName: text('attribute.name'),
    attributeNameformat: text('attribute.nameformat'),
});

export const samlUserSessionNoteMapper = defineMapper('saml', 'saml-user-session-note-mapper', {
    note: text('note'),
    friendlyName: text('friendly.name'),
    attributeName: text('attribute.name'),
    attributeNameformat: text('attribute.nameformat'),
});

export const samlRoleNameMapper = defineMapper('saml', 'saml-role-name-mapper', {
    role: text('role'),
    newRoleName: text('new.role.name'),
});

export const samlRoleListMapper = defineMapper('saml', 'saml-role-list-mapper', {
    attributeName: text('attribute.name', 'Role'),
    friendlyName: text('friendly.name'),
    attributeNameformat: text('attribute.nameformat'),
    single: flag('single', true),
});

export const samlUserAttributeNameidMapper = defineMapper('saml', 'saml-user-attribute-nameid-mapper', {
    mapperNameidFormat: text('mapper.nameid.format'),
    userAttribute: text('user.attribute'),
});
