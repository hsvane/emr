# US Core ImplementationGuide Resource - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* **US Core ImplementationGuide Resource**

## US Core ImplementationGuide Resource

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

| | |
| :--- | :--- |
| **Official URL**: http://hl7.org/fhir/us/core/ImplementationGuide/hl7.fhir.us.core | **Version**: 9.0.0 |
| **NPM package name**: hl7.fhir.us.core | **ComputableName**: USCore |

The US Core Implementation Guide defines the minimum set of FHIR RESTful interactions for each of the US Core Profiles to access patient data. The Data Access Framework and the Argonaut DSTU2 guides initially formed the basis for US Core. The Profiles are updated annually to support the latest requirements from The Office of the National Coordinator for Health Information Technology (ONC) U.S. Core Data for Interoperability (USCDI). For a summary of significant changes and a detailed list of the changes between versions, see the Change Notes at https://hl7.org/fhir/us/core/changes.html

* [XML](ImplementationGuide-hl7.fhir.us.core.xml)
* [JSON](ImplementationGuide-hl7.fhir.us.core.json)

### Cross Version Analysis

This is an R4 IG. None of the features it uses are changed in R4B, so it can be used as is with R4B systems. Packages for both [R4 (hl7.fhir.us.core.r4)](package.r4.tgz) and [R4B (hl7.fhir.us.core.r4b)](package.r4b.tgz) are available. 

### IG Dependencies

This IG Contains the following dependencies on other IGs.








### Global Profiles

*There are no Global profiles defined*

### Copyrights

This publication includes IP covered under the following statements.

* "Material on this site is the copyrighted property of the United States Postal Service® (Postal Service™). All rights reserved. The information and images presented here may not under any circumstances be reproduced or used without prior written permission. Users may view and download material from this site only for the following purposes: (a) for personal, non-commercial home use; (b) where the materials clearly state that these materials may be copied and reproduced according to the terms stated in those particular pages; or (c) with the express written permission of the Postal Service. In all other cases, you will need written permission from the Postal Service to reproduce, republish, upload, post, transmit, distribute or publicly display material from this Web site. Users agree not to use the site for sale, trade or other commercial purposes. Users may not use language that is threatening, abusive, vulgar, discourteous or criminal. Users also may not post or transmit information or materials that would violate rights of any third party or which contains a virus or other harmful component. The Postal Service reserves the right to remove or edit any messages or material submitted by users."For more information, see [[https://about.usps.com/who/legal/terms-of-use.htm](https://about.usps.com/who/legal/terms-of-use.htm)](https://about.usps.com/who/legal/terms-of-use.htm) .

* [USPS State Codes](http://terminology.hl7.org/6.5.0/CodeSystem-USPSStateCodes.html): [Practitioner/practitioner-1](Practitioner-practitioner-1.md), [USCoreJurisdictionExtension](StructureDefinition-us-core-jurisdiction.md)... Show 4 more, [USCoreLocationProfile](StructureDefinition-us-core-location.md), [USCoreOrganizationProfile](StructureDefinition-us-core-organization.md), [USCorePatientProfile](StructureDefinition-us-core-patient.md) and [USCorePractitionerProfile](StructureDefinition-us-core-practitioner.md)


* © Copyright 2022 American Medical Association

* [NUCC Provider Taxonomy](http://tx.fhir.org/r4/ValueSet/nucc-provider-taxonomy): [Bundle/66c8856b-ba11-4876-8aa8-467aad8c11a2](Bundle-66c8856b-ba11-4876-8aa8-467aad8c11a2.md)


* HL7 Inc.

* [Coverage Class Codes](http://hl7.org/fhir/R4/codesystem-coverage-class.html): [Coverage/coverage-example](Coverage-coverage-example.md) and [USCoreCoverageProfile](StructureDefinition-us-core-coverage.md)


* IEEE maintains copyright on all content from IEEE 11073 standards. All rights reserved. Implementers should obtain official copies of all applicable standards documents directly from IEEE. The inclusion of IEEE 11073 terminology codes and definitions in HL7 messages and related implementation guides is permitted under existing agreements. For permission regarding any other usage, please contact IEEE at copyrights@ieee.org.

* [ISO/IEEE 11073 Medical Device Communication Nomenclature](http://terminology.hl7.org/6.5.0/CodeSystem-v3-mdc.html): [Observation/satO2-fiO2](Observation-satO2-fiO2.md)


* ISO maintains the copyright on the country codes, and controls its use carefully. For further details see the ISO 3166 web page: [https://www.iso.org/iso-3166-country-codes.html](https://www.iso.org/iso-3166-country-codes.html)

* [ISO 3166-1 Codes for the representation of names of countries and their subdivisions — Part 1: Country code](http://terminology.hl7.org/6.5.0/CodeSystem-ISO3166Part1.html): [AUDIT_C](Questionnaire-AUDIT-C.md), [ExerciseVitalSign](Questionnaire-exercise-vital-sign.md)... Show 216 more, [HungerVitalSignExample](Questionnaire-hunger-vital-sign-example.md), [NarrativeStatus](ValueSet-us-core-narrative-status.md), [PHQ9Example](Questionnaire-phq-9-example.md), [PRAPAREExample](Questionnaire-prapare-example.md), [TAPS](Questionnaire-TAPS.md), [USCDIRequirement](StructureDefinition-uscdi-requirement.md), [USCore](Library-USCore-ModelInfo.md), [USCoreADIDocumentReferenceProfile](StructureDefinition-us-core-adi-documentreference.md), [USCoreAllergyIntolerance](StructureDefinition-us-core-allergyintolerance.md), [USCoreAllergyintoleranceClinicalStatus](SearchParameter-us-core-allergyintolerance-clinical-status.md), [USCoreAllergyintolerancePatient](SearchParameter-us-core-allergyintolerance-patient.md), [USCoreAuthenticationTimeExtension](StructureDefinition-us-core-authentication-time.md), [USCoreAverageBloodPressureProfile](StructureDefinition-us-core-average-blood-pressure.md), [USCoreBMIProfile](StructureDefinition-us-core-bmi.md), [USCoreBirthSexExtension](StructureDefinition-us-core-birthsex.md), [USCoreBloodPressureProfile](StructureDefinition-us-core-blood-pressure.md), [USCoreBodyHeightProfile](StructureDefinition-us-core-body-height.md), [USCoreBodyTemperatureProfile](StructureDefinition-us-core-body-temperature.md), [USCoreBodyWeightProfile](StructureDefinition-us-core-body-weight.md), [USCoreCareExperiencePreferenceProfile](StructureDefinition-us-core-care-experience-preference.md), [USCoreCarePlanCategoryExtensionCodes](CodeSystem-careplan-category.md), [USCoreCarePlanProfile](StructureDefinition-us-core-careplan.md), [USCoreCareTeam](StructureDefinition-us-core-careteam.md), [USCoreCareTeamRole](SearchParameter-us-core-careteam-role.md), [USCoreCareplanCategory](SearchParameter-us-core-careplan-category.md), [USCoreCareplanDate](SearchParameter-us-core-careplan-date.md), [USCoreCareplanPatient](SearchParameter-us-core-careplan-patient.md), [USCoreCareplanStatus](SearchParameter-us-core-careplan-status.md), [USCoreCareteamPatient](SearchParameter-us-core-careteam-patient.md), [USCoreCareteamStatus](SearchParameter-us-core-careteam-status.md), [USCoreCategory](CodeSystem-us-core-category.md), [USCoreCertifyingSystemRequirements](Requirements-us-core-certifying-system.md), [USCoreClientRequirements](Requirements-us-core-client.md), [USCoreClinicalNoteType](ValueSet-us-core-clinical-note-type.md), [USCoreClinicalResultObservationCategory](ValueSet-us-core-clinical-result-observation-category.md), [USCoreConditionAbatementDate](SearchParameter-us-core-condition-abatement-date.md), [USCoreConditionAssertedDate](SearchParameter-us-core-condition-asserted-date.md), [USCoreConditionCategory](SearchParameter-us-core-condition-category.md), [USCoreConditionCategoryExtensionCodes](CodeSystem-condition-category.md), [USCoreConditionClinicalStatus](SearchParameter-us-core-condition-clinical-status.md), [USCoreConditionCode](SearchParameter-us-core-condition-code.md), [USCoreConditionCodes](ValueSet-us-core-condition-code.md), [USCoreConditionEncounter](SearchParameter-us-core-condition-encounter.md), [USCoreConditionEncounterDiagnosisProfile](StructureDefinition-us-core-condition-encounter-diagnosis.md), [USCoreConditionLastUpdated](SearchParameter-us-core-condition-lastupdated.md), [USCoreConditionOnsetDate](SearchParameter-us-core-condition-onset-date.md), [USCoreConditionPatient](SearchParameter-us-core-condition-patient.md), [USCoreConditionProblemsHealthConcernsProfile](StructureDefinition-us-core-condition-problems-health-concerns.md), [USCoreConditionRecordedDate](SearchParameter-us-core-condition-recorded-date.md), [USCoreCoveragePatient](SearchParameter-us-core-coverage-patient.md), [USCoreCoverageProfile](StructureDefinition-us-core-coverage.md), [USCoreDevicePatient](SearchParameter-us-core-device-patient.md), [USCoreDeviceProfile](StructureDefinition-us-core-device.md), [USCoreDeviceStatus](SearchParameter-us-core-device-status.md), [USCoreDeviceType](SearchParameter-us-core-device-type.md), [USCoreDiagnosticReportCategory](ValueSet-us-core-diagnosticreport-category.md), [USCoreDiagnosticReportProfileLaboratoryReporting](StructureDefinition-us-core-diagnosticreport-lab.md), [USCoreDiagnosticReportProfileNoteExchange](StructureDefinition-us-core-diagnosticreport-note.md), [USCoreDiagnosticreportCategory](SearchParameter-us-core-diagnosticreport-category.md), [USCoreDiagnosticreportCode](SearchParameter-us-core-diagnosticreport-code.md), [USCoreDiagnosticreportDate](SearchParameter-us-core-diagnosticreport-date.md), [USCoreDiagnosticreportLastUpdated](SearchParameter-us-core-diagnosticreport-lastupdated.md), [USCoreDiagnosticreportPatient](SearchParameter-us-core-diagnosticreport-patient.md), [USCoreDiagnosticreportStatus](SearchParameter-us-core-diagnosticreport-status.md), [USCoreDirectEmailExtension](StructureDefinition-us-core-direct.md), [USCoreDocumentReferenceCategory](ValueSet-us-core-documentreference-category.md), [USCoreDocumentReferenceProfile](StructureDefinition-us-core-documentreference.md), [USCoreDocumentReferenceType](ValueSet-us-core-documentreference-type.md), [USCoreDocumentReferencesCategoryCodes](CodeSystem-us-core-documentreference-category.md), [USCoreDocumentreferenceCategory](SearchParameter-us-core-documentreference-category.md), [USCoreDocumentreferenceDate](SearchParameter-us-core-documentreference-date.md), [USCoreDocumentreferenceId](SearchParameter-us-core-documentreference-id.md), [USCoreDocumentreferencePatient](SearchParameter-us-core-documentreference-patient.md), [USCoreDocumentreferencePeriod](SearchParameter-us-core-documentreference-period.md), [USCoreDocumentreferenceStatus](SearchParameter-us-core-documentreference-status.md), [USCoreDocumentreferenceType](SearchParameter-us-core-documentreference-type.md), [USCoreEncounterClass](SearchParameter-us-core-encounter-class.md), [USCoreEncounterDate](SearchParameter-us-core-encounter-date.md), [USCoreEncounterDischargeDisposition](SearchParameter-us-core-encounter-discharge-disposition.md), [USCoreEncounterId](SearchParameter-us-core-encounter-id.md), [USCoreEncounterIdentifier](SearchParameter-us-core-encounter-identifier.md), [USCoreEncounterLastUpdated](SearchParameter-us-core-encounter-lastupdated.md), [USCoreEncounterLocation](SearchParameter-us-core-encounter-location.md), [USCoreEncounterPatient](SearchParameter-us-core-encounter-patient.md), [USCoreEncounterProfile](StructureDefinition-us-core-encounter.md), [USCoreEncounterStatus](SearchParameter-us-core-encounter-status.md), [USCoreEncounterType](SearchParameter-us-core-encounter-type.md), [USCoreEthnicity](SearchParameter-us-core-ethnicity.md), [USCoreEthnicityExtension](StructureDefinition-us-core-ethnicity.md), [USCoreExtensionQuestionnaireUri](StructureDefinition-us-core-extension-questionnaire-uri.md), [USCoreFamilyMemberHistoryProfile](StructureDefinition-us-core-familymemberhistory.md), [USCoreFamilyMemberHistoryRecorderExtension](StructureDefinition-us-core-familymemberhistory-recorder.md), [USCoreFamilymemberhistoryCode](SearchParameter-us-core-familymemberhistory-code.md), [USCoreFamilymemberhistoryPatient](SearchParameter-us-core-familymemberhistory-patient.md), [USCoreFetchDocumentReference](OperationDefinition-docref.md), [USCoreGenderIdentityExtension](StructureDefinition-us-core-genderIdentity.md), [USCoreGoalCodes](ValueSet-us-core-goal-description.md), [USCoreGoalDescription](SearchParameter-us-core-goal-description.md), [USCoreGoalLifecycleStatus](SearchParameter-us-core-goal-lifecycle-status.md), [USCoreGoalPatient](SearchParameter-us-core-goal-patient.md), [USCoreGoalProfile](StructureDefinition-us-core-goal.md), [USCoreGoalTargetDate](SearchParameter-us-core-goal-target-date.md), [USCoreHeadCircumferenceProfile](StructureDefinition-us-core-head-circumference.md), [USCoreHeartRateProfile](StructureDefinition-us-core-heart-rate.md), [USCoreImmunizationDate](SearchParameter-us-core-immunization-date.md), [USCoreImmunizationPatient](SearchParameter-us-core-immunization-patient.md), [USCoreImmunizationProfile](StructureDefinition-us-core-immunization.md), [USCoreImmunizationStatus](SearchParameter-us-core-immunization-status.md), [USCoreIndividualSexExtension](StructureDefinition-us-core-individual-sex.md), [USCoreInterpreterNeededExtension](StructureDefinition-us-core-interpreter-needed.md), [USCoreJurisdictionExtension](StructureDefinition-us-core-jurisdiction.md), [USCoreLaboratoryResultObservationProfile](StructureDefinition-us-core-observation-lab.md), [USCoreLaboratoryTestCodes](ValueSet-us-core-laboratory-test-codes.md), [USCoreLocationAddress](SearchParameter-us-core-location-address.md), [USCoreLocationAddressCity](SearchParameter-us-core-location-address-city.md), [USCoreLocationAddressPostalcode](SearchParameter-us-core-location-address-postalcode.md), [USCoreLocationAddressState](SearchParameter-us-core-location-address-state.md), [USCoreLocationName](SearchParameter-us-core-location-name.md), [USCoreLocationProfile](StructureDefinition-us-core-location.md), [USCoreLocationType](ValueSet-us-core-location-type.md), [USCoreMedicationAdherenceExtension](StructureDefinition-us-core-medication-adherence.md), [USCoreMedicationDispenseProfile](StructureDefinition-us-core-medicationdispense.md), [USCoreMedicationProfile](StructureDefinition-us-core-medication.md), [USCoreMedicationRequestProfile](StructureDefinition-us-core-medicationrequest.md), [USCoreMedicationdispensePatient](SearchParameter-us-core-medicationdispense-patient.md), [USCoreMedicationdispenseStatus](SearchParameter-us-core-medicationdispense-status.md), [USCoreMedicationdispenseType](SearchParameter-us-core-medicationdispense-type.md), [USCoreMedicationrequestAuthoredon](SearchParameter-us-core-medicationrequest-authoredon.md), [USCoreMedicationrequestEncounter](SearchParameter-us-core-medicationrequest-encounter.md), [USCoreMedicationrequestIntent](SearchParameter-us-core-medicationrequest-intent.md), [USCoreMedicationrequestPatient](SearchParameter-us-core-medicationrequest-patient.md), [USCoreMedicationrequestStatus](SearchParameter-us-core-medicationrequest-status.md), [USCoreNonLaboratoryCodes](ValueSet-us-core-diagnosticreport-report-and-note-codes.md), [USCoreObservationADIDocumentationProfile](StructureDefinition-us-core-observation-adi-documentation.md), [USCoreObservationCategory](SearchParameter-us-core-observation-category.md), [USCoreObservationClinicalResultProfile](StructureDefinition-us-core-observation-clinical-result.md), [USCoreObservationCode](SearchParameter-us-core-observation-code.md), [USCoreObservationDate](SearchParameter-us-core-observation-date.md), [USCoreObservationLastUpdated](SearchParameter-us-core-observation-lastupdated.md), [USCoreObservationOccupationProfile](StructureDefinition-us-core-observation-occupation.md), [USCoreObservationPatient](SearchParameter-us-core-observation-patient.md), [USCoreObservationPregnancyIntentProfile](StructureDefinition-us-core-observation-pregnancyintent.md), [USCoreObservationPregnancyStatusProfile](StructureDefinition-us-core-observation-pregnancystatus.md), [USCoreObservationScreeningAssessmentProfile](StructureDefinition-us-core-observation-screening-assessment.md), [USCoreObservationSexualOrientationProfile](StructureDefinition-us-core-observation-sexual-orientation.md), [USCoreObservationSmokingStatusStatus](ValueSet-us-core-observation-smoking-status-status.md), [USCoreObservationStatus](SearchParameter-us-core-observation-status.md), [USCoreOrganizationAddress](SearchParameter-us-core-organization-address.md), [USCoreOrganizationName](SearchParameter-us-core-organization-name.md), [USCoreOrganizationProfile](StructureDefinition-us-core-organization.md), [USCorePatientBirthdate](SearchParameter-us-core-patient-birthdate.md), [USCorePatientDeathDate](SearchParameter-us-core-patient-death-date.md), [USCorePatientFamily](SearchParameter-us-core-patient-family.md), [USCorePatientGiven](SearchParameter-us-core-patient-given.md), [USCorePatientId](SearchParameter-us-core-patient-id.md), [USCorePatientIdentifier](SearchParameter-us-core-patient-identifier.md), [USCorePatientName](SearchParameter-us-core-patient-name.md), [USCorePatientProfile](StructureDefinition-us-core-patient.md), [USCorePediatricBMIforAgeObservationProfile](StructureDefinition-pediatric-bmi-for-age.md), [USCorePediatricHeadOccipitalFrontalCircumferencePercentileProfile](StructureDefinition-head-occipital-frontal-circumference-percentile.md), [USCorePediatricWeightForHeightObservationProfile](StructureDefinition-pediatric-weight-for-height.md), [USCorePractitionerId](SearchParameter-us-core-practitioner-id.md), [USCorePractitionerIdentifier](SearchParameter-us-core-practitioner-identifier.md), [USCorePractitionerName](SearchParameter-us-core-practitioner-name.md), [USCorePractitionerProfile](StructureDefinition-us-core-practitioner.md), [USCorePractitionerRoleProfile](StructureDefinition-us-core-practitionerrole.md), [USCorePractitionerRoleSpecialty](ValueSet-us-core-practitionerrole-specialty.md), [USCorePractitionerrolePractitioner](SearchParameter-us-core-practitionerrole-practitioner.md), [USCorePractitionerroleSpecialty](SearchParameter-us-core-practitionerrole-specialty.md), [USCoreProblemOrHealthConcern](ValueSet-us-core-problem-or-health-concern.md), [USCoreProcedureCode](SearchParameter-us-core-procedure-code.md), [USCoreProcedureCodes](ValueSet-us-core-procedure-code.md), [USCoreProcedureDate](SearchParameter-us-core-procedure-date.md), [USCoreProcedurePatient](SearchParameter-us-core-procedure-patient.md), [USCoreProcedureProfile](StructureDefinition-us-core-procedure.md), [USCoreProcedureStatus](SearchParameter-us-core-procedure-status.md), [USCoreProvenance](StructureDefinition-us-core-provenance.md), [USCorePulseOximetryProfile](StructureDefinition-us-core-pulse-oximetry.md), [USCoreQuestionnaireResponseProfile](StructureDefinition-us-core-questionnaireresponse.md), [USCoreQuestionnaireresponseAuthored](SearchParameter-us-core-questionnaireresponse-authored.md), [USCoreQuestionnaireresponseId](SearchParameter-us-core-questionnaireresponse-id.md), [USCoreQuestionnaireresponsePatient](SearchParameter-us-core-questionnaireresponse-patient.md), [USCoreQuestionnaireresponseQuestionnaire](SearchParameter-us-core-questionnaireresponse-questionnaire.md), [USCoreQuestionnaireresponseStatus](SearchParameter-us-core-questionnaireresponse-status.md), [USCoreRace](SearchParameter-us-core-race.md), [USCoreRaceExtension](StructureDefinition-us-core-race.md), [USCoreRelatedPersonProfile](StructureDefinition-us-core-relatedperson.md), [USCoreRelatedpersonId](SearchParameter-us-core-relatedperson-id.md), [USCoreRelatedpersonName](SearchParameter-us-core-relatedperson-name.md), [USCoreRelatedpersonPatient](SearchParameter-us-core-relatedperson-patient.md), [USCoreRespiratoryRateProfile](StructureDefinition-us-core-respiratory-rate.md), [USCoreScreeningAssessmentConditionCategory](ValueSet-us-core-screening-assessment-condition-category.md), [USCoreScreeningAssessmentObservationCategory](ValueSet-us-core-screening-assessment-observation-category.md), [USCoreScreeningAssessmentObservationMaximumCategory](ValueSet-us-core-screening-assessment-observation-maximum-category.md), [USCoreServerRequirements](Requirements-us-core-server.md), [USCoreServiceRequestCategoryCodes](ValueSet-us-core-servicerequest-category.md), [USCoreServiceRequestProfile](StructureDefinition-us-core-servicerequest.md), [USCoreServicerequestAuthored](SearchParameter-us-core-servicerequest-authored.md), [USCoreServicerequestCategory](SearchParameter-us-core-servicerequest-category.md), [USCoreServicerequestCode](SearchParameter-us-core-servicerequest-code.md), [USCoreServicerequestId](SearchParameter-us-core-servicerequest-id.md), [USCoreServicerequestPatient](SearchParameter-us-core-servicerequest-patient.md), [USCoreServicerequestStatus](SearchParameter-us-core-servicerequest-status.md), [USCoreSexExtension](StructureDefinition-us-core-sex.md), [USCoreSimpleObservationCategory](ValueSet-us-core-simple-observation-category.md), [USCoreSimpleObservationProfile](StructureDefinition-us-core-simple-observation.md), [USCoreSmokingStatusProfile](StructureDefinition-us-core-smokingstatus.md), [USCoreSpecimenCondition](ValueSet-us-core-specimen-condition.md), [USCoreSpecimenId](SearchParameter-us-core-specimen-id.md), [USCoreSpecimenPatient](SearchParameter-us-core-specimen-patient.md), [USCoreSpecimenProfile](StructureDefinition-us-core-specimen.md), [USCoreTreatmentInterventionPreferenceProfile](StructureDefinition-us-core-treatment-intervention-preference.md), [USCoreTribalAffiliationExtension](StructureDefinition-us-core-tribal-affiliation.md), [USCoreVitalSignsProfile](StructureDefinition-us-core-vital-signs.md), [UsCoreClientCapabilityStatement](CapabilityStatement-us-core-client.md) and [UsCoreServerCapabilityStatement](CapabilityStatement-us-core-server.md)


* Licensing information can be found [here](https://www.nubc.org/license) These codes are listed within the UB-04 Data Specifications Manual. The Official UB-04 Data Specifications Manual, copyrighted by the American Hospital Association, is the only official source of UB-04 billing information adopted by the National Uniform Billing Committee. No other publication—governmental or private/commercial—can be considered authoritative. The AHA wants to make you aware that the use of codes, descriptions, or any other content contained in the manual to be used in a software application, publication, or any other derivative work must be properly licensed by the AHA. If your organization uses or intends to use any of the codes or other related content from the manual in this manner, please contact the AHA’s licensing manager, Tim Carlson, at 312.893.6816 or tcarlson@aha.org

* [AHA NUBC Patient Discharge Status Codes](http://terminology.hl7.org/6.5.0/CodeSystem-AHANUBCPatientDischargeStatus.html): [Encounter/1036](Encounter-1036.md) and [USCoreEncounterProfile](StructureDefinition-us-core-encounter.md)


* Most of the information on the CDC and ATSDR websites is not subject to copyright, is in the public domain, and may be freely used or reproduced without obtaining copyright permission. For information and exceptions regarding use of CDC material please see [[https://www.cdc.gov/other/agencymaterials.html](https://www.cdc.gov/other/agencymaterials.html)](https://www.cdc.gov/other/agencymaterials.html) 

* [Vaccine Administered Code Set (CVX)](http://terminology.hl7.org/6.5.0/CodeSystem-CVX.html): [Immunization/imm-1](Immunization-imm-1.md) and [USCoreImmunizationProfile](StructureDefinition-us-core-immunization.md)


* Most of the information on the CDC and ATSDR websites is not subject to copyright, is in the public domain, and may be freely used or reproduced without obtaining copyright permission.For information and exceptions regarding use of CDC material please see [https://www.cdc.gov/other/agencymaterials.html](https://www.cdc.gov/other/agencymaterials.html).

* [CDC Race and Ethnicity](http://terminology.hl7.org/6.5.0/CodeSystem-CDCREC.html): [Patient/child-example](Patient-child-example.md), [Patient/deceased-example](Patient-deceased-example.md), [Patient/example](Patient-example.md) and [Patient/infant-example](Patient-infant-example.md)


* Some content from IHE® Copyright © 2015 [IHE International, Inc](http://www.ihe.net/Governance/#Intellectual_Property) .

* [IHE Format Code set for use with Document Sharing](http://tx.fhir.org/r4/ValueSet/formatcode): [Bundle/66c8856b-ba11-4876-8aa8-467aad8c11a2](Bundle-66c8856b-ba11-4876-8aa8-467aad8c11a2.md), [DocumentReference/episode-summary](DocumentReference-episode-summary.md), [Saint Luke's Hospital of Kansas City](Organization-saint-luke-w-endpoint.md), [USCoreADIDocumentReferenceProfile](StructureDefinition-us-core-adi-documentreference.md) and [USCoreDocumentReferenceProfile](StructureDefinition-us-core-documentreference.md)


* Some content from IHE® Copyright © 2015 IHE International, Inc. This content is from the IHE Technical Frameworks and Supplements, available for free download and use at [http://www.ihe.net/Technical_Frameworks/](http://www.ihe.net/Technical_Frameworks/)

* [Endpoint Connection Type](http://hl7.org/fhir/R4/codesystem-endpoint-connection-type.html): [Bundle/66c8856b-ba11-4876-8aa8-467aad8c11a2](Bundle-66c8856b-ba11-4876-8aa8-467aad8c11a2.md) and [Saint Luke's Hospital of Kansas City](Organization-saint-luke-w-endpoint.md)


* The UCUM codes, UCUM table (regardless of format), and UCUM Specification are copyright 1999-2009, Regenstrief Institute, Inc. and the Unified Codes for Units of Measures (UCUM) Organization. All rights reserved. [https://ucum.org/trac/wiki/TermsOfUse](https://ucum.org/trac/wiki/TermsOfUse)

* [Unified Code for Units of Measure (UCUM)](http://hl7.org/fhir/uv/xver-r5.r4/0.1.0/CodeSystem-v3-ucum.html): [AUDIT_C](Questionnaire-AUDIT-C.md), [ExerciseVitalSign](Questionnaire-exercise-vital-sign.md)... Show 61 more, [MedicationDispense/medicationdispense-example](MedicationDispense-medicationdispense-example.md), [MedicationRequest/medicationrequest-coded-oral-axid](MedicationRequest-medicationrequest-coded-oral-axid.md), [MedicationRequest/medicationrequest-contained-oral-axid](MedicationRequest-medicationrequest-contained-oral-axid.md), [MedicationRequest/medicationrequest-referenced-oral-axid](MedicationRequest-medicationrequest-referenced-oral-axid.md), [Observation/10-minute-apgar-score](Observation-10-minute-apgar-score.md), [Observation/AUDIT-C-item-example-68517-2](Observation-AUDIT-C-item-example-68517-2.md), [Observation/AUDIT-C-item-example-75626-2](Observation-AUDIT-C-item-example-75626-2.md), [Observation/average-blood-pressure](Observation-average-blood-pressure.md), [Observation/blood-pressure](Observation-blood-pressure.md), [Observation/bmi](Observation-bmi.md), [Observation/bp-data-absent](Observation-bp-data-absent.md), [Observation/capillary-refill-time-nail-bed](Observation-capillary-refill-time-nail-bed.md), [Observation/cbc-erythrocytes](Observation-cbc-erythrocytes.md), [Observation/cbc-hematocrit](Observation-cbc-hematocrit.md), [Observation/cbc-hemoglobin](Observation-cbc-hemoglobin.md), [Observation/cbc-leukocytes](Observation-cbc-leukocytes.md), [Observation/cbc-mch](Observation-cbc-mch.md), [Observation/cbc-mchc](Observation-cbc-mchc.md), [Observation/cbc-mcv](Observation-cbc-mcv.md), [Observation/cbc-platelets](Observation-cbc-platelets.md), [Observation/dxa-femur-l-armass-bmd](Observation-dxa-femur-l-armass-bmd.md), [Observation/dxa-femur-l-t-score-bmd](Observation-dxa-femur-l-t-score-bmd.md), [Observation/dxa-femur-l-z-score-bmd](Observation-dxa-femur-l-z-score-bmd.md), [Observation/dxa-hip-l-armass-bmd](Observation-dxa-hip-l-armass-bmd.md), [Observation/dxa-hip-l-t-score-bmd](Observation-dxa-hip-l-t-score-bmd.md), [Observation/dxa-hip-l-z-score-bmd](Observation-dxa-hip-l-z-score-bmd.md), [Observation/exercise-per-day](Observation-exercise-per-day.md), [Observation/exercise-per-week](Observation-exercise-per-week.md), [Observation/head-circumference](Observation-head-circumference.md), [Observation/heart-rate](Observation-heart-rate.md), [Observation/height](Observation-height.md), [Observation/length](Observation-length.md), [Observation/ofc-percentile](Observation-ofc-percentile.md), [Observation/oxygen-saturation](Observation-oxygen-saturation.md), [Observation/p-r-interval-ekg-lead](Observation-p-r-interval-ekg-lead.md), [Observation/pack-years-example](Observation-pack-years-example.md), [Observation/pediatric-bmi-example](Observation-pediatric-bmi-example.md), [Observation/pediatric-wt-example](Observation-pediatric-wt-example.md), [Observation/q-t-interval-ekg-lead](Observation-q-t-interval-ekg-lead.md), [Observation/qrs-dur-ekg-lead](Observation-qrs-dur-ekg-lead.md), [Observation/respiratory-rate](Observation-respiratory-rate.md), [Observation/satO2-fiO2](Observation-satO2-fiO2.md), [Observation/serum-bun](Observation-serum-bun.md), [Observation/serum-calcium](Observation-serum-calcium.md), [Observation/serum-chloride](Observation-serum-chloride.md), [Observation/serum-co2](Observation-serum-co2.md), [Observation/serum-creatinine](Observation-serum-creatinine.md), [Observation/serum-glucose](Observation-serum-glucose.md), [Observation/serum-potassium](Observation-serum-potassium.md), [Observation/serum-sodium](Observation-serum-sodium.md), [Observation/temperature](Observation-temperature.md), [Observation/urobilinogen](Observation-urobilinogen.md), [Observation/weight](Observation-weight.md), [USCoreBodyHeightProfile](StructureDefinition-us-core-body-height.md), [USCoreBodyTemperatureProfile](StructureDefinition-us-core-body-temperature.md), [USCoreBodyWeightProfile](StructureDefinition-us-core-body-weight.md), [USCoreHeadCircumferenceProfile](StructureDefinition-us-core-head-circumference.md), [USCoreMedicationDispenseProfile](StructureDefinition-us-core-medicationdispense.md), [USCoreMedicationRequestProfile](StructureDefinition-us-core-medicationrequest.md), [USCoreSmokingStatusProfile](StructureDefinition-us-core-smokingstatus.md) and [USCoreVitalSignsProfile](StructureDefinition-us-core-vital-signs.md)


* This is an extensible set.

* [SubscriberPolicyholder Relationship Codes](http://hl7.org/fhir/R4/codesystem-subscriber-relationship.html): [Coverage/coverage-example](Coverage-coverage-example.md) and [USCoreCoverageProfile](StructureDefinition-us-core-coverage.md)


* This material contains content from [LOINC](http://loinc.org). LOINC is copyright © 1995-2020, Regenstrief Institute, Inc. and the Logical Observation Identifiers Names and Codes (LOINC) Committee and is available at no cost under the [license](http://loinc.org/license). LOINC® is a registered United States trademark of Regenstrief Institute, Inc.

* [LOINC](http://terminology.hl7.org/6.5.0/CodeSystem-v3-loinc.html): [AUDIT_C](Questionnaire-AUDIT-C.md), [Bundle/docref-example-1](Bundle-docref-example-1.md)... Show 202 more, [Bundle/docref-example-2](Bundle-docref-example-2.md), [DiagnosticReport/bone-density-report](DiagnosticReport-bone-density-report.md), [DiagnosticReport/cardiology-report](DiagnosticReport-cardiology-report.md), [DiagnosticReport/cbc](DiagnosticReport-cbc.md), [DiagnosticReport/chest-xray-report](DiagnosticReport-chest-xray-report.md), [DiagnosticReport/metabolic-panel](DiagnosticReport-metabolic-panel.md), [DocumentReference/adi-dnr](DocumentReference-adi-dnr.md), [DocumentReference/discharge-summary](DocumentReference-discharge-summary.md), [DocumentReference/episode-summary](DocumentReference-episode-summary.md), [DocumentReference/living-will](DocumentReference-living-will.md), [DocumentReference/polst](DocumentReference-polst.md), [ExerciseVitalSign](Questionnaire-exercise-vital-sign.md), [HungerVitalSignExample](Questionnaire-hunger-vital-sign-example.md), [Observation/10-minute-apgar-color](Observation-10-minute-apgar-color.md), [Observation/10-minute-apgar-heart-rate](Observation-10-minute-apgar-heart-rate.md), [Observation/10-minute-apgar-muscle-tone](Observation-10-minute-apgar-muscle-tone.md), [Observation/10-minute-apgar-reflex-irritability](Observation-10-minute-apgar-reflex-irritability.md), [Observation/10-minute-apgar-respiratory-effort](Observation-10-minute-apgar-respiratory-effort.md), [Observation/10-minute-apgar-score](Observation-10-minute-apgar-score.md), [Observation/10-minute-apgar-score-panel](Observation-10-minute-apgar-score-panel.md), [Observation/ADI-example](Observation-ADI-example.md), [Observation/AHC-HRSN-item-example-68517-2](Observation-AHC-HRSN-item-example-68517-2.md), [Observation/AUDIT-C-item-example-68517-2](Observation-AUDIT-C-item-example-68517-2.md), [Observation/AUDIT-C-item-example-68519-8](Observation-AUDIT-C-item-example-68519-8.md), [Observation/AUDIT-C-item-example-68520-6](Observation-AUDIT-C-item-example-68520-6.md), [Observation/AUDIT-C-item-example-75626-2](Observation-AUDIT-C-item-example-75626-2.md), [Observation/AUDIT-C-panel-example-72109-2](Observation-AUDIT-C-panel-example-72109-2.md), [Observation/EVS-item-example-68516-4](Observation-EVS-item-example-68516-4.md), [Observation/EVS-item-example-89555-7](Observation-EVS-item-example-89555-7.md), [Observation/EVS-panel-example-89574-8](Observation-EVS-panel-example-89574-8.md), [Observation/HVS-item-example-88122-7](Observation-HVS-item-example-88122-7.md), [Observation/HVS-item-example-88123-5](Observation-HVS-item-example-88123-5.md), [Observation/HVS-item-example-88124-3](Observation-HVS-item-example-88124-3.md), [Observation/HVS-panel-example-88121-9](Observation-HVS-panel-example-88121-9.md), [Observation/PHQ9-item-example-44250-9](Observation-PHQ9-item-example-44250-9.md), [Observation/PHQ9-item-example-44251-7](Observation-PHQ9-item-example-44251-7.md), [Observation/PHQ9-item-example-44252-5](Observation-PHQ9-item-example-44252-5.md), [Observation/PHQ9-item-example-44253-3](Observation-PHQ9-item-example-44253-3.md), [Observation/PHQ9-item-example-44254-1](Observation-PHQ9-item-example-44254-1.md), [Observation/PHQ9-item-example-44255-8](Observation-PHQ9-item-example-44255-8.md), [Observation/PHQ9-item-example-44258-2](Observation-PHQ9-item-example-44258-2.md), [Observation/PHQ9-item-example-44259-0](Observation-PHQ9-item-example-44259-0.md), [Observation/PHQ9-item-example-44260-8](Observation-PHQ9-item-example-44260-8.md), [Observation/PHQ9-item-example-44261-6](Observation-PHQ9-item-example-44261-6.md), [Observation/PHQ9-item-example-69722-7](Observation-PHQ9-item-example-69722-7.md), [Observation/PHQ9-panel-example-44249-1](Observation-PHQ9-panel-example-44249-1.md), [Observation/PRAPARE-item-example-54899-0](Observation-PRAPARE-item-example-54899-0.md), [Observation/PRAPARE-item-example-56051-6](Observation-PRAPARE-item-example-56051-6.md), [Observation/PRAPARE-item-example-56799-0](Observation-PRAPARE-item-example-56799-0.md), [Observation/PRAPARE-item-example-63512-8](Observation-PRAPARE-item-example-63512-8.md), [Observation/PRAPARE-item-example-63586-2](Observation-PRAPARE-item-example-63586-2.md), [Observation/PRAPARE-item-example-67875-5](Observation-PRAPARE-item-example-67875-5.md), [Observation/PRAPARE-item-example-71802-3](Observation-PRAPARE-item-example-71802-3.md), [Observation/PRAPARE-item-example-76437-3](Observation-PRAPARE-item-example-76437-3.md), [Observation/PRAPARE-item-example-76501-6](Observation-PRAPARE-item-example-76501-6.md), [Observation/PRAPARE-item-example-82589-3](Observation-PRAPARE-item-example-82589-3.md), [Observation/PRAPARE-item-example-93026-3](Observation-PRAPARE-item-example-93026-3.md), [Observation/PRAPARE-item-example-93027-1](Observation-PRAPARE-item-example-93027-1.md), [Observation/PRAPARE-item-example-93028-9](Observation-PRAPARE-item-example-93028-9.md), [Observation/PRAPARE-item-example-93029-7](Observation-PRAPARE-item-example-93029-7.md), [Observation/PRAPARE-item-example-93030-5](Observation-PRAPARE-item-example-93030-5.md), [Observation/PRAPARE-item-example-93033-9](Observation-PRAPARE-item-example-93033-9.md), [Observation/PRAPARE-item-example-93034-7](Observation-PRAPARE-item-example-93034-7.md), [Observation/PRAPARE-item-example-93035-4](Observation-PRAPARE-item-example-93035-4.md), [Observation/PRAPARE-item-example-93038-8](Observation-PRAPARE-item-example-93038-8.md), [Observation/PRAPARE-multiselect-item-example-32624-9-answer0](Observation-PRAPARE-multiselect-item-example-32624-9-answer0.md), [Observation/PRAPARE-multiselect-item-example-32624-9-answer1](Observation-PRAPARE-multiselect-item-example-32624-9-answer1.md), [Observation/PRAPARE-multiselect-item-example-93031-3-answer0](Observation-PRAPARE-multiselect-item-example-93031-3-answer0.md), [Observation/PRAPARE-multiselect-item-example-93031-3-answer1](Observation-PRAPARE-multiselect-item-example-93031-3-answer1.md), [Observation/PRAPARE-panel-example-93025-5](Observation-PRAPARE-panel-example-93025-5.md), [Observation/PRAPARE-panel-example-93039-6](Observation-PRAPARE-panel-example-93039-6.md), [Observation/PRAPARE-panel-example-93040-4](Observation-PRAPARE-panel-example-93040-4.md), [Observation/PRAPARE-panel-example-93041-2](Observation-PRAPARE-panel-example-93041-2.md), [Observation/PRAPARE-panel-example-93042-0](Observation-PRAPARE-panel-example-93042-0.md), [Observation/PRAPARE-panel-example-93043-8](Observation-PRAPARE-panel-example-93043-8.md), [Observation/TAPS-item-example-75889-6](Observation-TAPS-item-example-75889-6.md), [Observation/TAPS-item-example-88037-7](Observation-TAPS-item-example-88037-7.md), [Observation/TAPS-item-example-96842-0](Observation-TAPS-item-example-96842-0.md), [Observation/TAPS-item-example-96843-8](Observation-TAPS-item-example-96843-8.md), [Observation/TAPS-item-example-96844-6](Observation-TAPS-item-example-96844-6.md), [Observation/TAPS-panel-example-96841-2](Observation-TAPS-panel-example-96841-2.md), [Observation/alcohol-use-status](Observation-alcohol-use-status.md), [Observation/alcoholic-drinks-per-day](Observation-alcoholic-drinks-per-day.md), [Observation/at-home-in-vitro-test](Observation-at-home-in-vitro-test.md), [Observation/average-blood-pressure](Observation-average-blood-pressure.md), [Observation/blood-pressure](Observation-blood-pressure.md), [Observation/bmi](Observation-bmi.md), [Observation/bp-data-absent](Observation-bp-data-absent.md), [Observation/capillary-refill-time-nail-bed](Observation-capillary-refill-time-nail-bed.md), [Observation/care-experience-preference](Observation-care-experience-preference.md), [Observation/cbc-erythrocytes](Observation-cbc-erythrocytes.md), [Observation/cbc-hematocrit](Observation-cbc-hematocrit.md), [Observation/cbc-hemoglobin](Observation-cbc-hemoglobin.md), [Observation/cbc-leukocytes](Observation-cbc-leukocytes.md), [Observation/cbc-mch](Observation-cbc-mch.md), [Observation/cbc-mchc](Observation-cbc-mchc.md), [Observation/cbc-mcv](Observation-cbc-mcv.md), [Observation/cbc-platelets](Observation-cbc-platelets.md), [Observation/dxa-femur-l-armass-bmd](Observation-dxa-femur-l-armass-bmd.md), [Observation/dxa-femur-l-t-score-bmd](Observation-dxa-femur-l-t-score-bmd.md), [Observation/dxa-femur-l-z-score-bmd](Observation-dxa-femur-l-z-score-bmd.md), [Observation/dxa-hip-l-armass-bmd](Observation-dxa-hip-l-armass-bmd.md), [Observation/dxa-hip-l-t-score-bmd](Observation-dxa-hip-l-t-score-bmd.md), [Observation/dxa-hip-l-z-score-bmd](Observation-dxa-hip-l-z-score-bmd.md), [Observation/e-cig-user](Observation-e-cig-user.md), [Observation/ekg-impression](Observation-ekg-impression.md), [Observation/ekg-lead](Observation-ekg-lead.md), [Observation/exercise-per-day](Observation-exercise-per-day.md), [Observation/exercise-per-week](Observation-exercise-per-week.md), [Observation/head-circumference](Observation-head-circumference.md), [Observation/heart-rate](Observation-heart-rate.md), [Observation/heart-rate-rhythm](Observation-heart-rate-rhythm.md), [Observation/height](Observation-height.md), [Observation/jugular-vein-distension](Observation-jugular-vein-distension.md), [Observation/length](Observation-length.md), [Observation/no-ADI-example](Observation-no-ADI-example.md), [Observation/observation-occupation](Observation-observation-occupation.md), [Observation/observation-occupation-industry-unknown](Observation-observation-occupation-industry-unknown.md), [Observation/observation-occupation-unknown](Observation-observation-occupation-unknown.md), [Observation/ofc-percentile](Observation-ofc-percentile.md), [Observation/oxygen-saturation](Observation-oxygen-saturation.md), [Observation/p-r-interval-ekg-lead](Observation-p-r-interval-ekg-lead.md), [Observation/pediatric-bmi-example](Observation-pediatric-bmi-example.md), [Observation/pediatric-wt-example](Observation-pediatric-wt-example.md), [Observation/pregnancy-intent](Observation-pregnancy-intent.md), [Observation/pregnancy-status](Observation-pregnancy-status.md), [Observation/pulse-intensity-palpation](Observation-pulse-intensity-palpation.md), [Observation/q-t-interval-ekg-lead](Observation-q-t-interval-ekg-lead.md), [Observation/qrs-dur-ekg-lead](Observation-qrs-dur-ekg-lead.md), [Observation/respiratory-rate](Observation-respiratory-rate.md), [Observation/satO2-fiO2](Observation-satO2-fiO2.md), [Observation/serum-bun](Observation-serum-bun.md), [Observation/serum-calcium](Observation-serum-calcium.md), [Observation/serum-chloride](Observation-serum-chloride.md), [Observation/serum-co2](Observation-serum-co2.md), [Observation/serum-creatinine](Observation-serum-creatinine.md), [Observation/serum-glucose](Observation-serum-glucose.md), [Observation/serum-potassium](Observation-serum-potassium.md), [Observation/serum-sodium](Observation-serum-sodium.md), [Observation/simple-observation-cognitive-status](Observation-simple-observation-cognitive-status.md), [Observation/simple-observation-disability-status](Observation-simple-observation-disability-status.md), [Observation/simple-observation-functional-status](Observation-simple-observation-functional-status.md), [Observation/some-day-smoker](Observation-some-day-smoker.md), [Observation/temperature](Observation-temperature.md), [Observation/treatment-intervention-preference](Observation-treatment-intervention-preference.md), [Observation/urobilinogen](Observation-urobilinogen.md), [Observation/weight](Observation-weight.md), [Observation/xray-chest-findings](Observation-xray-chest-findings.md), [Observation/xray-chest-impression](Observation-xray-chest-impression.md), [PHQ9Example](Questionnaire-phq-9-example.md), [PRAPAREExample](Questionnaire-prapare-example.md), [QuestionnaireResponse/AUDIT-C](QuestionnaireResponse-AUDIT-C.md), [QuestionnaireResponse/TAPS](QuestionnaireResponse-TAPS.md), [QuestionnaireResponse/hunger-vital-sign-example](QuestionnaireResponse-hunger-vital-sign-example.md), [QuestionnaireResponse/phq-9-example](QuestionnaireResponse-phq-9-example.md), [QuestionnaireResponse/prapare-example](QuestionnaireResponse-prapare-example.md), [ServiceRequest/bmp](ServiceRequest-bmp.md), [ServiceRequest/cbc](ServiceRequest-cbc.md), [ServiceRequest/chest-xray](ServiceRequest-chest-xray.md), [ServiceRequest/ekg](ServiceRequest-ekg.md), [ServiceRequest/servicerequest-dnr-example1](ServiceRequest-servicerequest-dnr-example1.md), [TAPS](Questionnaire-TAPS.md), [USCoreADIDocumentReferenceProfile](StructureDefinition-us-core-adi-documentreference.md), [USCoreAverageBloodPressureProfile](StructureDefinition-us-core-average-blood-pressure.md), [USCoreBMIProfile](StructureDefinition-us-core-bmi.md), [USCoreBloodPressureProfile](StructureDefinition-us-core-blood-pressure.md), [USCoreBodyHeightProfile](StructureDefinition-us-core-body-height.md), [USCoreBodyTemperatureProfile](StructureDefinition-us-core-body-temperature.md), [USCoreBodyWeightProfile](StructureDefinition-us-core-body-weight.md), [USCoreCareExperiencePreferenceProfile](StructureDefinition-us-core-care-experience-preference.md), [USCoreClinicalNoteType](ValueSet-us-core-clinical-note-type.md), [USCoreDiagnosticReportCategory](ValueSet-us-core-diagnosticreport-category.md), [USCoreDiagnosticReportProfileLaboratoryReporting](StructureDefinition-us-core-diagnosticreport-lab.md), [USCoreDiagnosticReportProfileNoteExchange](StructureDefinition-us-core-diagnosticreport-note.md), [USCoreDocumentReferenceProfile](StructureDefinition-us-core-documentreference.md), [USCoreDocumentReferenceType](ValueSet-us-core-documentreference-type.md), [USCoreFetchDocumentReference](OperationDefinition-docref.md), [USCoreGoalCodes](ValueSet-us-core-goal-description.md), [USCoreGoalProfile](StructureDefinition-us-core-goal.md), [USCoreHeadCircumferenceProfile](StructureDefinition-us-core-head-circumference.md), [USCoreHeartRateProfile](StructureDefinition-us-core-heart-rate.md), [USCoreInterpreterNeededExtension](StructureDefinition-us-core-interpreter-needed.md), [USCoreLaboratoryResultObservationProfile](StructureDefinition-us-core-observation-lab.md), [USCoreLaboratoryTestCodes](ValueSet-us-core-laboratory-test-codes.md), [USCoreMedicationAdherenceExtension](StructureDefinition-us-core-medication-adherence.md), [USCoreNonLaboratoryCodes](ValueSet-us-core-diagnosticreport-report-and-note-codes.md), [USCoreObservationADIDocumentationProfile](StructureDefinition-us-core-observation-adi-documentation.md), [USCoreObservationOccupationProfile](StructureDefinition-us-core-observation-occupation.md), [USCoreObservationPregnancyIntentProfile](StructureDefinition-us-core-observation-pregnancyintent.md), [USCoreObservationPregnancyStatusProfile](StructureDefinition-us-core-observation-pregnancystatus.md), [USCoreObservationScreeningAssessmentProfile](StructureDefinition-us-core-observation-screening-assessment.md), [USCoreObservationSexualOrientationProfile](StructureDefinition-us-core-observation-sexual-orientation.md), [USCorePediatricBMIforAgeObservationProfile](StructureDefinition-pediatric-bmi-for-age.md), [USCorePediatricHeadOccipitalFrontalCircumferencePercentileProfile](StructureDefinition-head-occipital-frontal-circumference-percentile.md), [USCorePediatricWeightForHeightObservationProfile](StructureDefinition-pediatric-weight-for-height.md), [USCoreProcedureCodes](ValueSet-us-core-procedure-code.md), [USCoreProcedureProfile](StructureDefinition-us-core-procedure.md), [USCorePulseOximetryProfile](StructureDefinition-us-core-pulse-oximetry.md), [USCoreRespiratoryRateProfile](StructureDefinition-us-core-respiratory-rate.md), [USCoreServiceRequestProfile](StructureDefinition-us-core-servicerequest.md), [USCoreTreatmentInterventionPreferenceProfile](StructureDefinition-us-core-treatment-intervention-preference.md) and [USCoreVitalSignsProfile](StructureDefinition-us-core-vital-signs.md)


* This material contains content that is copyright of SNOMED International. Implementers of these specifications must have the appropriate SNOMED CT Affiliate license - for more information contact [https://www.snomed.org/get-snomed](https://www.snomed.org/get-snomed) or [info@snomed.org](mailto:info@snomed.org).

* [SNOMED Clinical Terms&reg; (SNOMED CT&reg;)](http://hl7.org/fhir/R4/codesystem-snomedct.html): [AllergyIntolerance/example](AllergyIntolerance-example.md), [AllergyIntolerance/non-pharmacologic-agent-example](AllergyIntolerance-non-pharmacologic-agent-example.md)... Show 74 more, [Bundle/allergyintolerance-provenance-example1](Bundle-allergyintolerance-provenance-example1.md), [Bundle/allergyintolerance-provenance-example2](Bundle-allergyintolerance-provenance-example2.md), [CarePlan/careplan-ulcer-example](CarePlan-careplan-ulcer-example.md), [Condition/condition-SDOH-example](Condition-condition-SDOH-example.md), [Condition/condition-duodenal-ulcer](Condition-condition-duodenal-ulcer.md), [Condition/condition-duodenal-ulcer-res](Condition-condition-duodenal-ulcer-res.md), [Condition/encounter-diagnosis-example1](Condition-encounter-diagnosis-example1.md), [Condition/encounter-diagnosis-example2](Condition-encounter-diagnosis-example2.md), [Condition/health-concern-example](Condition-health-concern-example.md), [Device/udi-2](Device-udi-2.md), [Device/udi-3](Device-udi-3.md), [Device/udi-4](Device-udi-4.md), [Device/udi-5](Device-udi-5.md), [Encounter/1036](Encounter-1036.md), [Encounter/delivery](Encounter-delivery.md), [Encounter/example-1](Encounter-example-1.md), [FamilyMemberHistory/familymemberhistory-example](FamilyMemberHistory-familymemberhistory-example.md), [Goal/goal-sdoh-2](Goal-goal-sdoh-2.md), [Holy Family Hospital](Location-hospital.md), [Media/chest-xray](Media-chest-xray.md), [MedicationRequest/medicationrequest-coded-oral-axid](MedicationRequest-medicationrequest-coded-oral-axid.md), [MedicationRequest/medicationrequest-contained-oral-axid](MedicationRequest-medicationrequest-contained-oral-axid.md), [MedicationRequest/medicationrequest-referenced-oral-axid](MedicationRequest-medicationrequest-referenced-oral-axid.md), [MedicationRequest/self-tylenol](MedicationRequest-self-tylenol.md), [Observation/10-minute-apgar-score-panel](Observation-10-minute-apgar-score-panel.md), [Observation/ADI-example](Observation-ADI-example.md), [Observation/alcohol-use-status](Observation-alcohol-use-status.md), [Observation/at-home-in-vitro-test](Observation-at-home-in-vitro-test.md), [Observation/average-blood-pressure](Observation-average-blood-pressure.md), [Observation/e-cig-user](Observation-e-cig-user.md), [Observation/no-ADI-example](Observation-no-ADI-example.md), [Observation/pack-years-example](Observation-pack-years-example.md), [Observation/pregnancy-intent](Observation-pregnancy-intent.md), [Observation/pregnancy-status](Observation-pregnancy-status.md), [Observation/simple-observation-functional-status](Observation-simple-observation-functional-status.md), [Observation/simple-observation-sdoh](Observation-simple-observation-sdoh.md), [Observation/some-day-smoker](Observation-some-day-smoker.md), [Observation/substance-use-status](Observation-substance-use-status.md), [Patient/child-example](Patient-child-example.md), [Patient/deceased-example](Patient-deceased-example.md), [Patient/example](Patient-example.md), [Patient/infant-example](Patient-infant-example.md), [Procedure/rehab](Procedure-rehab.md), [ServiceRequest/bmp](ServiceRequest-bmp.md), [ServiceRequest/cbc](ServiceRequest-cbc.md), [ServiceRequest/chest-xray](ServiceRequest-chest-xray.md), [ServiceRequest/ekg](ServiceRequest-ekg.md), [ServiceRequest/foodpantry-referral](ServiceRequest-foodpantry-referral.md), [ServiceRequest/rehab](ServiceRequest-rehab.md), [ServiceRequest/servicerequest-dnr-example1](ServiceRequest-servicerequest-dnr-example1.md), [Specimen/example-serum-lipemic](Specimen-example-serum-lipemic.md), [Specimen/specimen-example-serum](Specimen-specimen-example-serum.md), [Specimen/specimen-example-urine](Specimen-specimen-example-urine.md), [Specimen/specimen-example-whole-blood](Specimen-specimen-example-whole-blood.md), [US-Core example CareTeam](CareTeam-missing-coded-data-example.md), [USCoreAllergyIntolerance](StructureDefinition-us-core-allergyintolerance.md), [USCoreCarePlanProfile](StructureDefinition-us-core-careplan.md), [USCoreConditionCodes](ValueSet-us-core-condition-code.md), [USCoreConditionEncounterDiagnosisProfile](StructureDefinition-us-core-condition-encounter-diagnosis.md), [USCoreConditionProblemsHealthConcernsProfile](StructureDefinition-us-core-condition-problems-health-concerns.md), [USCoreDeviceProfile](StructureDefinition-us-core-device.md), [USCoreFamilyMemberHistoryProfile](StructureDefinition-us-core-familymemberhistory.md), [USCoreGoalCodes](ValueSet-us-core-goal-description.md), [USCoreGoalProfile](StructureDefinition-us-core-goal.md), [USCoreImmunizationProfile](StructureDefinition-us-core-immunization.md), [USCoreIndividualSexExtension](StructureDefinition-us-core-individual-sex.md), [USCoreMedicationRequestProfile](StructureDefinition-us-core-medicationrequest.md), [USCoreObservationPregnancyIntentProfile](StructureDefinition-us-core-observation-pregnancyintent.md), [USCoreProcedureCodes](ValueSet-us-core-procedure-code.md), [USCoreProcedureProfile](StructureDefinition-us-core-procedure.md), [USCoreServiceRequestCategoryCodes](ValueSet-us-core-servicerequest-category.md), [USCoreServiceRequestProfile](StructureDefinition-us-core-servicerequest.md), [USCoreSmokingStatusProfile](StructureDefinition-us-core-smokingstatus.md) and [USCoreSpecimenProfile](StructureDefinition-us-core-specimen.md)


* This material derives from the HL7 Terminology (THO). THO is copyright ©1989+ Health Level Seven International and is made available under the CC0 designation. For more licensing information see: [https://terminology.hl7.org/license.html](https://terminology.hl7.org/license.html)

* [HL7 Document Format Codes](http://terminology.hl7.org/7.1.0/CodeSystem-v3-HL7DocumentFormatCodes.html): [Bundle/docref-example-1](Bundle-docref-example-1.md), [USCoreADIDocumentReferenceProfile](StructureDefinition-us-core-adi-documentreference.md) and [USCoreDocumentReferenceProfile](StructureDefinition-us-core-documentreference.md)


* Used by permission of HL7 International, all rights reserved Creative Commons License

* [US Core Condition Category Extension Codes](CodeSystem-condition-category.md): [Condition/health-concern-example](Condition-health-concern-example.md), [USCoreConditionProblemsHealthConcernsProfile](StructureDefinition-us-core-condition-problems-health-concerns.md) and [USCoreProblemOrHealthConcern](ValueSet-us-core-problem-or-health-concern.md)
* [US Core Category](CodeSystem-us-core-category.md): [Condition/condition-SDOH-example](Condition-condition-SDOH-example.md), [Observation/ADI-example](Observation-ADI-example.md)... Show 69 more, [Observation/AHC-HRSN-item-example-68517-2](Observation-AHC-HRSN-item-example-68517-2.md), [Observation/HVS-item-example-88122-7](Observation-HVS-item-example-88122-7.md), [Observation/HVS-item-example-88123-5](Observation-HVS-item-example-88123-5.md), [Observation/HVS-item-example-88124-3](Observation-HVS-item-example-88124-3.md), [Observation/HVS-panel-example-88121-9](Observation-HVS-panel-example-88121-9.md), [Observation/PHQ9-item-example-44250-9](Observation-PHQ9-item-example-44250-9.md), [Observation/PHQ9-item-example-44251-7](Observation-PHQ9-item-example-44251-7.md), [Observation/PHQ9-item-example-44252-5](Observation-PHQ9-item-example-44252-5.md), [Observation/PHQ9-item-example-44253-3](Observation-PHQ9-item-example-44253-3.md), [Observation/PHQ9-item-example-44254-1](Observation-PHQ9-item-example-44254-1.md), [Observation/PHQ9-item-example-44255-8](Observation-PHQ9-item-example-44255-8.md), [Observation/PHQ9-item-example-44258-2](Observation-PHQ9-item-example-44258-2.md), [Observation/PHQ9-item-example-44259-0](Observation-PHQ9-item-example-44259-0.md), [Observation/PHQ9-item-example-44260-8](Observation-PHQ9-item-example-44260-8.md), [Observation/PHQ9-item-example-44261-6](Observation-PHQ9-item-example-44261-6.md), [Observation/PHQ9-item-example-69722-7](Observation-PHQ9-item-example-69722-7.md), [Observation/PHQ9-panel-example-44249-1](Observation-PHQ9-panel-example-44249-1.md), [Observation/PRAPARE-item-example-54899-0](Observation-PRAPARE-item-example-54899-0.md), [Observation/PRAPARE-item-example-56051-6](Observation-PRAPARE-item-example-56051-6.md), [Observation/PRAPARE-item-example-56799-0](Observation-PRAPARE-item-example-56799-0.md), [Observation/PRAPARE-item-example-63512-8](Observation-PRAPARE-item-example-63512-8.md), [Observation/PRAPARE-item-example-63586-2](Observation-PRAPARE-item-example-63586-2.md), [Observation/PRAPARE-item-example-67875-5](Observation-PRAPARE-item-example-67875-5.md), [Observation/PRAPARE-item-example-71802-3](Observation-PRAPARE-item-example-71802-3.md), [Observation/PRAPARE-item-example-76437-3](Observation-PRAPARE-item-example-76437-3.md), [Observation/PRAPARE-item-example-76501-6](Observation-PRAPARE-item-example-76501-6.md), [Observation/PRAPARE-item-example-82589-3](Observation-PRAPARE-item-example-82589-3.md), [Observation/PRAPARE-item-example-93026-3](Observation-PRAPARE-item-example-93026-3.md), [Observation/PRAPARE-item-example-93027-1](Observation-PRAPARE-item-example-93027-1.md), [Observation/PRAPARE-item-example-93028-9](Observation-PRAPARE-item-example-93028-9.md), [Observation/PRAPARE-item-example-93029-7](Observation-PRAPARE-item-example-93029-7.md), [Observation/PRAPARE-item-example-93030-5](Observation-PRAPARE-item-example-93030-5.md), [Observation/PRAPARE-item-example-93033-9](Observation-PRAPARE-item-example-93033-9.md), [Observation/PRAPARE-item-example-93034-7](Observation-PRAPARE-item-example-93034-7.md), [Observation/PRAPARE-item-example-93035-4](Observation-PRAPARE-item-example-93035-4.md), [Observation/PRAPARE-item-example-93038-8](Observation-PRAPARE-item-example-93038-8.md), [Observation/PRAPARE-multiselect-item-example-32624-9-answer0](Observation-PRAPARE-multiselect-item-example-32624-9-answer0.md), [Observation/PRAPARE-multiselect-item-example-32624-9-answer1](Observation-PRAPARE-multiselect-item-example-32624-9-answer1.md), [Observation/PRAPARE-multiselect-item-example-93031-3-answer0](Observation-PRAPARE-multiselect-item-example-93031-3-answer0.md), [Observation/PRAPARE-multiselect-item-example-93031-3-answer1](Observation-PRAPARE-multiselect-item-example-93031-3-answer1.md), [Observation/PRAPARE-panel-example-93025-5](Observation-PRAPARE-panel-example-93025-5.md), [Observation/PRAPARE-panel-example-93039-6](Observation-PRAPARE-panel-example-93039-6.md), [Observation/PRAPARE-panel-example-93040-4](Observation-PRAPARE-panel-example-93040-4.md), [Observation/PRAPARE-panel-example-93041-2](Observation-PRAPARE-panel-example-93041-2.md), [Observation/PRAPARE-panel-example-93042-0](Observation-PRAPARE-panel-example-93042-0.md), [Observation/PRAPARE-panel-example-93043-8](Observation-PRAPARE-panel-example-93043-8.md), [Observation/care-experience-preference](Observation-care-experience-preference.md), [Observation/no-ADI-example](Observation-no-ADI-example.md), [Observation/simple-observation-cognitive-status](Observation-simple-observation-cognitive-status.md), [Observation/simple-observation-disability-status](Observation-simple-observation-disability-status.md), [Observation/simple-observation-functional-status](Observation-simple-observation-functional-status.md), [Observation/simple-observation-sdoh](Observation-simple-observation-sdoh.md), [Observation/treatment-intervention-preference](Observation-treatment-intervention-preference.md), [PRAPAREExample](Questionnaire-prapare-example.md), [ServiceRequest/foodpantry-referral](ServiceRequest-foodpantry-referral.md), [ServiceRequest/rehab](ServiceRequest-rehab.md), [ServiceRequest/servicerequest-dnr-example1](ServiceRequest-servicerequest-dnr-example1.md), [USCoreCareExperiencePreferenceProfile](StructureDefinition-us-core-care-experience-preference.md), [USCoreConditionProblemsHealthConcernsProfile](StructureDefinition-us-core-condition-problems-health-concerns.md), [USCoreObservationADIDocumentationProfile](StructureDefinition-us-core-observation-adi-documentation.md), [USCoreObservationScreeningAssessmentProfile](StructureDefinition-us-core-observation-screening-assessment.md), [USCoreScreeningAssessmentConditionCategory](ValueSet-us-core-screening-assessment-condition-category.md), [USCoreScreeningAssessmentObservationCategory](ValueSet-us-core-screening-assessment-observation-category.md), [USCoreScreeningAssessmentObservationMaximumCategory](ValueSet-us-core-screening-assessment-observation-maximum-category.md), [USCoreServiceRequestCategoryCodes](ValueSet-us-core-servicerequest-category.md), [USCoreServiceRequestProfile](StructureDefinition-us-core-servicerequest.md), [USCoreSimpleObservationCategory](ValueSet-us-core-simple-observation-category.md), [USCoreSimpleObservationProfile](StructureDefinition-us-core-simple-observation.md) and [USCoreTreatmentInterventionPreferenceProfile](StructureDefinition-us-core-treatment-intervention-preference.md)
* [US Core DocumentReferences Category Codes](CodeSystem-us-core-documentreference-category.md): [Bundle/docref-example-1](Bundle-docref-example-1.md), [Bundle/docref-example-2](Bundle-docref-example-2.md)... Show 4 more, [DocumentReference/discharge-summary](DocumentReference-discharge-summary.md), [DocumentReference/episode-summary](DocumentReference-episode-summary.md), [USCoreDocumentReferenceCategory](ValueSet-us-core-documentreference-category.md) and [USCoreDocumentReferenceProfile](StructureDefinition-us-core-documentreference.md)


* Using RxNorm codes of type SAB=RXNORM as this specification describes does not require a UMLS license. Access to the full set of RxNorm definitions, and/or additional use of other RxNorm structures and information requires a UMLS license. The use of RxNorm in this specification is pursuant to HL7's status as a licensee of the NLM UMLS. HL7's license does not convey the right to use RxNorm to any users of this specification; implementers must acquire a license to use RxNorm in their own right.

* [RxNorm](http://terminology.hl7.org/6.5.0/CodeSystem-v3-rxNorm.html): [Medication/uscore-med1](Medication-uscore-med1.md), [Medication/uscore-med2](Medication-uscore-med2.md)... Show 4 more, [MedicationDispense/medicationdispense-example](MedicationDispense-medicationdispense-example.md), [MedicationRequest/medicationrequest-coded-oral-axid](MedicationRequest-medicationrequest-coded-oral-axid.md), [MedicationRequest/medicationrequest-contained-oral-axid](MedicationRequest-medicationrequest-contained-oral-axid.md) and [MedicationRequest/self-tylenol](MedicationRequest-self-tylenol.md)


### Expansion Parameters

In HL7 FHIR, expansion parameters are special query parameters that you can pass to a ValueSet $expand operation to control and customize how the ValueSet is expanded (i.e., how the full list of codes/concepts is generated from the ValueSet definition). US Core uses the following parameters.

* Parameter: system-version
  * Value: SNOMED CT[US]
* Parameter: system-version
  * Value: [Observation Category Codes v4.0.1](http://tx.fhir.org/r4/ValueSet/observation-category)
* Parameter: system-version
  * Value: [US Core DocumentReferences Category Codes v9.0.0](CodeSystem-us-core-documentreference-category.md)
* Parameter: system-version
  * Value: [v3 Code System NullFlavor v2018-08-12](http://tx.fhir.org/r4/ValueSet/v3-NullFlavor)
* Parameter: default-valueset-version
  * Value: [V3 Value SetServiceDeliveryLocationRoleType v2014-03-26](http://tx.fhir.org/r4/ValueSet/v3-ServiceDeliveryLocationRoleType)
* Parameter: default-valueset-version
  * Value: [CMS Place of Service Codes (POS) v1.0.0](http://terminology.hl7.org/7.1.0/ValueSet-CMSPlaceOfServiceCodes.html)
* Parameter: system-version
  * Value: [NarrativeStatus v4.0.1](http://hl7.org/fhir/R4/codesystem-narrative-status.html)
* Parameter: system-version
  * Value: [ObservationStatus v4.0.1](http://hl7.org/fhir/R4/codesystem-observation-status.html)
* Parameter: default-valueset-version
  * Value: [Practice Setting Code Value Set v4.0.1](http://hl7.org/fhir/R4/valueset-c80-practice-codes.html)
* Parameter: system-version
  * Value: [US Core Category v9.0.0](CodeSystem-us-core-category.md)
* Parameter: default-valueset-version
  * Value: [v2 Specimen Condition v2.9](http://tx.fhir.org/r4/ValueSet/v2-0493)
* Parameter: system-version
  * Value: [Condition Category Codes v4.0.1](http://tx.fhir.org/r4/ValueSet/condition-category)
* Parameter: system-version
  * Value: [US Core Condition Category Extension Codes v9.0.0](CodeSystem-condition-category.md)
* Parameter: default-valueset-version
  * Value: [Service Request Category Codes v4.0.1](http://hl7.org/fhir/R4/valueset-servicerequest-category.html)
* Parameter: default-valueset-version
  * Value: [Document Type Value Set v4.0.1](http://hl7.org/fhir/R4/valueset-c80-doc-typecodes.html)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/AllergyIntolerance-clinical-status|4.0.1](http://hl7.org/fhir/SearchParameter/AllergyIntolerance-clinical-status|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/clinical-patient|4.0.1](http://hl7.org/fhir/SearchParameter/clinical-patient|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/CarePlan-category|4.0.1](http://hl7.org/fhir/SearchParameter/CarePlan-category|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/clinical-date|4.0.1](http://hl7.org/fhir/SearchParameter/clinical-date|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/CarePlan-status|4.0.1](http://hl7.org/fhir/SearchParameter/CarePlan-status|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/CareTeam-status|4.0.1](http://hl7.org/fhir/SearchParameter/CareTeam-status|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Condition-abatement-date|4.0.1](http://hl7.org/fhir/SearchParameter/Condition-abatement-date|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Condition-category|4.0.1](http://hl7.org/fhir/SearchParameter/Condition-category|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Condition-clinical-status|4.0.1](http://hl7.org/fhir/SearchParameter/Condition-clinical-status|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/clinical-code|4.0.1](http://hl7.org/fhir/SearchParameter/clinical-code|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Condition-encounter|4.0.1](http://hl7.org/fhir/SearchParameter/Condition-encounter|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Resource-lastUpdated|4.0.1](http://hl7.org/fhir/SearchParameter/Resource-lastUpdated|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Condition-onset-date|4.0.1](http://hl7.org/fhir/SearchParameter/Condition-onset-date|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Condition-recorded-date|4.0.1](http://hl7.org/fhir/SearchParameter/Condition-recorded-date|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Coverage-patient|4.0.1](http://hl7.org/fhir/SearchParameter/Coverage-patient|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Device-patient|4.0.1](http://hl7.org/fhir/SearchParameter/Device-patient|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Device-status|4.0.1](http://hl7.org/fhir/SearchParameter/Device-status|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Device-type|4.0.1](http://hl7.org/fhir/SearchParameter/Device-type|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/DiagnosticReport-category|4.0.1](http://hl7.org/fhir/SearchParameter/DiagnosticReport-category|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/DiagnosticReport-status|4.0.1](http://hl7.org/fhir/SearchParameter/DiagnosticReport-status|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/DocumentReference-category|4.0.1](http://hl7.org/fhir/SearchParameter/DocumentReference-category|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/DocumentReference-date|4.0.1](http://hl7.org/fhir/SearchParameter/DocumentReference-date|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Resource-id|4.0.1](http://hl7.org/fhir/SearchParameter/Resource-id|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/DocumentReference-period|4.0.1](http://hl7.org/fhir/SearchParameter/DocumentReference-period|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/DocumentReference-status|4.0.1](http://hl7.org/fhir/SearchParameter/DocumentReference-status|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/clinical-type|4.0.1](http://hl7.org/fhir/SearchParameter/clinical-type|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Encounter-class|4.0.1](http://hl7.org/fhir/SearchParameter/Encounter-class|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/clinical-identifier|4.0.1](http://hl7.org/fhir/SearchParameter/clinical-identifier|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Encounter-location|4.0.1](http://hl7.org/fhir/SearchParameter/Encounter-location|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Encounter-status|4.0.1](http://hl7.org/fhir/SearchParameter/Encounter-status|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Goal-lifecycle-status|4.0.1](http://hl7.org/fhir/SearchParameter/Goal-lifecycle-status|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Goal-target-date|4.0.1](http://hl7.org/fhir/SearchParameter/Goal-target-date|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Immunization-status|4.0.1](http://hl7.org/fhir/SearchParameter/Immunization-status|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Location-address-city|4.0.1](http://hl7.org/fhir/SearchParameter/Location-address-city|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Location-address-postalcode|4.0.1](http://hl7.org/fhir/SearchParameter/Location-address-postalcode|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Location-address-state|4.0.1](http://hl7.org/fhir/SearchParameter/Location-address-state|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Location-address|4.0.1](http://hl7.org/fhir/SearchParameter/Location-address|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Location-name|4.0.1](http://hl7.org/fhir/SearchParameter/Location-name|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/medications-status|4.0.1](http://hl7.org/fhir/SearchParameter/medications-status|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/MedicationDispense-type|4.0.1](http://hl7.org/fhir/SearchParameter/MedicationDispense-type|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/MedicationRequest-authoredon|4.0.1](http://hl7.org/fhir/SearchParameter/MedicationRequest-authoredon|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/medications-encounter|4.0.1](http://hl7.org/fhir/SearchParameter/medications-encounter|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/MedicationRequest-intent|4.0.1](http://hl7.org/fhir/SearchParameter/MedicationRequest-intent|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Observation-category|4.0.1](http://hl7.org/fhir/SearchParameter/Observation-category|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Observation-status|4.0.1](http://hl7.org/fhir/SearchParameter/Observation-status|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Organization-address|4.0.1](http://hl7.org/fhir/SearchParameter/Organization-address|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Organization-name|4.0.1](http://hl7.org/fhir/SearchParameter/Organization-name|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/individual-birthdate|4.0.1](http://hl7.org/fhir/SearchParameter/individual-birthdate|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Patient-death-date|4.0.1](http://hl7.org/fhir/SearchParameter/Patient-death-date|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/individual-family|4.0.1](http://hl7.org/fhir/SearchParameter/individual-family|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/individual-given|4.0.1](http://hl7.org/fhir/SearchParameter/individual-given|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Patient-identifier|4.0.1](http://hl7.org/fhir/SearchParameter/Patient-identifier|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Patient-name|4.0.1](http://hl7.org/fhir/SearchParameter/Patient-name|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Practitioner-identifier|4.0.1](http://hl7.org/fhir/SearchParameter/Practitioner-identifier|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Practitioner-name|4.0.1](http://hl7.org/fhir/SearchParameter/Practitioner-name|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/PractitionerRole-practitioner|4.0.1](http://hl7.org/fhir/SearchParameter/PractitionerRole-practitioner|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/PractitionerRole-specialty|4.0.1](http://hl7.org/fhir/SearchParameter/PractitionerRole-specialty|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Procedure-status|4.0.1](http://hl7.org/fhir/SearchParameter/Procedure-status|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/QuestionnaireResponse-authored|4.0.1](http://hl7.org/fhir/SearchParameter/QuestionnaireResponse-authored|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/QuestionnaireResponse-patient|4.0.1](http://hl7.org/fhir/SearchParameter/QuestionnaireResponse-patient|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/QuestionnaireResponse-questionnaire|4.0.1](http://hl7.org/fhir/SearchParameter/QuestionnaireResponse-questionnaire|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/QuestionnaireResponse-status|4.0.1](http://hl7.org/fhir/SearchParameter/QuestionnaireResponse-status|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/RelatedPerson-name|4.0.1](http://hl7.org/fhir/SearchParameter/RelatedPerson-name|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/RelatedPerson-patient|4.0.1](http://hl7.org/fhir/SearchParameter/RelatedPerson-patient|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/ServiceRequest-authored|4.0.1](http://hl7.org/fhir/SearchParameter/ServiceRequest-authored|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/ServiceRequest-category|4.0.1](http://hl7.org/fhir/SearchParameter/ServiceRequest-category|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/ServiceRequest-status|4.0.1](http://hl7.org/fhir/SearchParameter/ServiceRequest-status|4.0.1)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/SearchParameter/Specimen-patient|4.0.1](http://hl7.org/fhir/SearchParameter/Specimen-patient|4.0.1)
* Parameter: default-canonical-version
  * Value: [SMART App Launch](http://hl7.org/fhir/smart-app-launch/STU2.2/index.html)
* Parameter: default-canonical-version
  * Value: [SDC Base Questionnaire](http://hl7.org/fhir/uv/sdc/STU4/StructureDefinition-sdc-questionnaire.html)
* Parameter: default-canonical-version
  * Value: [http://hl7.org/fhir/OperationDefinition/ValueSet-expand|4.0.1](http://hl7.org/fhir/OperationDefinition/ValueSet-expand|4.0.1)

### Parameter Settings

The following [IG Parameters](https://confluence.hl7.org/display/FHIR/Implementation+Guide+Parameters) are set for this Implementation Guide:

* code: copyrightyear
value: 2026+
* code: releaselabel
value: STU 9
* code: path-pages
value: input/pagecontent
* code: path-pages
value: input/intro-notes
* code: path-liquid
value: input/liquid
* code: path-expansion-params
value: input/resources/Parameters-manifest.json
* code: active-tables
value: false
* code: apply-contact
value: true
* code: apply-jurisdiction
value: true
* code: apply-publisher
value: true
* code: apply-version
value: true
* code: show-inherited-invariants
value: false
* code: usage-stats-opt-out
value: true
* code: suppressed-ids
value: DocumentReference/discharge-summary
* code: tabbed-snapshots
value: true
* code: no-narrative
value: DocumentReference/discharge-summary
* code: no-narrative
value: Bundle/docref-example-1
* code: no-narrative
value: Bundle/docref-example-2
* code: version-comparison-master
value: 8.0.1
* code: version-comparison
value: 8.0.1
* code: version-comparison
value: 7.0.0
* code: version-comparison
value: 6.1.0
* code: version-comparison
value: 5.0.1
* code: version-comparison
value: 4.0.0
* code: version-comparison
value: 3.1.1
* code: html-exempt
value: comparison-argo/vs-manifestation-or-symptom-manifestation-or-symptom.html
* code: html-exempt
value: comparison-argo/vs-observation-status-us-core-observation-smoking-status-status.html
* code: html-exempt
value: comparison-argo/sd-argo-diagnosticreport-us-core-diagnosticreport-note.html
* code: html-exempt
value: comparison-argo/vs-c80-doc-typecodes-us-core-documentreference-type.html
* code: html-exempt
value: comparison-argo/vs-c80-practice-codes-c80-practice-codes.html
* code: html-exempt
value: comparison-argo/vs-observation-methods-observation-methods.html
* code: html-exempt
value: comparison-argo/sd-argo-procedure-us-core-procedure.html
* code: html-exempt
value: comparison-argo/vs-procedure-followup-procedure-followup.html
* code: html-exempt
value: comparison-argo/vs-procedure-category-procedure-category.html
* code: html-exempt
value: comparison-argo/vs-condition-category-condition-category.html
* code: html-exempt
value: comparison-argo/index.html
* code: html-exempt
value: comparison-argo/vs-route-codes-route-codes.html
* code: html-exempt
value: comparison-argo/sd-argo-goal-us-core-goal.html
* code: html-exempt
value: comparison-argo/sd-argo-medication-us-core-medication.html
* code: html-exempt
value: comparison-argo/sd-argo-allergyintolerance-us-core-allergyintolerance.html
* code: html-exempt
value: comparison-argo/vs-medication-codes-medication-codes.html
* code: html-exempt
value: comparison-argo/sd-argo-condition-us-core-condition-encounter-diagnosis.html
* code: html-exempt
value: comparison-argo/vs-diagnostic-service-sections-diagnostic-service-sections.html
* code: html-exempt
value: comparison-argo/sd-argo-documentreference-us-core-documentreference.html
* code: html-exempt
value: comparison-argo/vs-formatcodes-v3-HL7FormatCodes.html
* code: html-exempt
value: comparison-argo/sd-argo-birthsex-us-core-birthsex.html
* code: html-exempt
value: comparison-argo/vs-goal-category-goal-category.html
* code: html-exempt
value: comparison-argo/sd-argo-immunization-us-core-immunization.html
* code: html-exempt
value: comparison-argo/vs-goal-start-event-goal-start-event.html
* code: html-exempt
value: comparison-argo/sd-argo-diagnosticreport-us-core-diagnosticreport-lab.html
* code: html-exempt
value: comparison-argo/vs-observation-category-observation-category.html
* code: html-exempt
value: comparison-argo/vs-report-codes-us-core-diagnosticreport-report-and-note-codes.html
* code: html-exempt
value: comparison-argo/sd-argo-condition-us-core-condition-problems-health-concerns.html
* code: html-exempt
value: comparison-argo/vs-observation-codes-us-core-laboratory-test-codes.html
* code: html-exempt
value: comparison-argo/vs-procedure-type-us-core-procedure-code.html
* code: html-exempt
value: comparison-argo/vs-body-site-body-site.html
* code: html-exempt
value: comparison-argo/vs-goal-priority-goal-priority.html
* code: html-exempt
value: comparison-argo/sd-argo-careplan-us-core-careplan.html
* code: html-exempt
value: comparison-argo/vs-c80-facilitycodes-c80-facilitycodes.html
* code: html-exempt
value: comparison-argo/vs-immunization-site-immunization-site.html
* code: html-exempt
value: comparison-argo/vs-substance-code-substance-code.html
* code: html-exempt
value: comparison-argo/vs-observation-codes-observation-codes.html
* code: html-exempt
value: comparison-argo/vs-immunization-route-immunization-route.html
* code: html-exempt
value: comparison-argo/vs-condition-code-condition-code.html
* code: html-exempt
value: comparison-argo/vs-procedure-outcome-procedure-outcome.html
* code: html-exempt
value: comparison-argo/vs-condition-stage-condition-stage.html
* code: html-exempt
value: comparison-argo/vs-condition-severity-condition-severity.html
* code: html-exempt
value: comparison-argo/vs-report-codes-us-core-laboratory-test-codes.html
* code: html-exempt
value: comparison-argo/vs-vacc-status-immunization-status.html
* code: html-exempt
value: comparison-argo/vs-device-action-device-action.html
* code: html-exempt
value: comparison-argo/vs-narrative-status-us-core-narrative-status.html
* code: ipa-comparison
value: {current}
* code: ips-comparison
value: {current}
* code: pin-canonicals
value: pin-all
* code: pin-manifest
value: manifest
* code: auto-oid-root
value: 2.16.840.1.113883.4.642.40.2
* code: fmm-definition
value: changes-between-versions.html#us-core-maturity-levels
* code: path-history
value: http://hl7.org/fhir/us/core/history.html

