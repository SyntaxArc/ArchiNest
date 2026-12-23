import { defineMapper, flag, text } from './protocol-mapper-config.js';

export const oid4vcContextMapper = defineMapper('oid4vc', 'oid4vc-context-mapper', {
    context: text('context', 'https://www.w3.org/2018/credentials/v1'),
    vcMandatory: flag('vc.mandatory', false),
    vcDisplay: text('vc.display'),
    mdocNamespace: text('mdoc.namespace'),
});

export const oid4vcVcTypeMapper = defineMapper('oid4vc', 'oid4vc-vc-type-mapper', {
    vcTypeProperty: text('vcTypeProperty'),
    vcMandatory: flag('vc.mandatory', false),
    vcDisplay: text('vc.display'),
    mdocNamespace: text('mdoc.namespace'),
});

export const oid4vcSubjectIdMapper = defineMapper('oid4vc', 'oid4vc-subject-id-mapper', {
    claimName: text('claim.name', 'id'),
    userAttribute: text('userAttribute', 'username'),
    vcMandatory: flag('vc.mandatory', false),
    vcDisplay: text('vc.display'),
    mdocNamespace: text('mdoc.namespace'),
});

export const oid4vcGeneratedIdMapper = defineMapper('oid4vc', 'oid4vc-generated-id-mapper', {
    claimName: text('claim.name', 'id'),
    vcMandatory: flag('vc.mandatory', false),
    vcDisplay: text('vc.display'),
    mdocNamespace: text('mdoc.namespace'),
});

export const oid4vcIssuedAtTimeClaimMapper = defineMapper('oid4vc', 'oid4vc-issued-at-time-claim-mapper', {
    claimName: text('claim.name', 'iat'),
    truncateToTimeUnit: text('truncateToTimeUnit'),
    valueSource: text('valueSource', 'COMPUTE'),
    vcMandatory: flag('vc.mandatory', false),
    vcDisplay: text('vc.display'),
    mdocNamespace: text('mdoc.namespace'),
});

export const oid4vcStaticClaimMapper = defineMapper('oid4vc', 'oid4vc-static-claim-mapper', {
    claimName: text('claim.name'),
    staticValue: text('staticValue'),
    vcMandatory: flag('vc.mandatory', false),
    vcDisplay: text('vc.display'),
    mdocNamespace: text('mdoc.namespace'),
});

export const oid4vcTargetRoleMapper = defineMapper('oid4vc', 'oid4vc-target-role-mapper', {
    clientId: text('clientId', 'roles'),
    vcMandatory: flag('vc.mandatory', false),
    vcDisplay: text('vc.display'),
    mdocNamespace: text('mdoc.namespace'),
});

export const oid4vcUserAttributeMapper = defineMapper('oid4vc', 'oid4vc-user-attribute-mapper', {
    claimName: text('claim.name'),
    userAttribute: text('userAttribute'),
    aggregateAttributes: flag('aggregateAttributes'),
    vcMandatory: flag('vc.mandatory', false),
    vcDisplay: text('vc.display'),
    mdocNamespace: text('mdoc.namespace'),
});

export const dockerV2AllowAllMapper = defineMapper('docker-v2', 'docker-v2-allow-all-mapper', {});
