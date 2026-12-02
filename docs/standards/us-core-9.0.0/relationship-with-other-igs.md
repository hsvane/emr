# Relationship With Other IGs - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Guidance**](guidance.md)
* **Relationship With Other IGs**

## Relationship With Other IGs

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

### Scope and Context of US Core

US Core is intended to provide an implementable standard for FHIR based interfaces for provider and patient facing systems providing:

* An exchange Standard for [U.S. Core Data for Interoperability (USCDI)](https://www.healthit.gov/isa/united-states-core-data-interoperability-uscdi) and comments and requests from the US Realm FHIR community.
* A set of conformance requirements that enforce a set of 'minimum requirements' on FHIR resources to create the US Core Profiles specifying rules for the elements, extensions, vocabularies, and value sets, and the RESTful API interactions.
* For use by US stakeholders when implementing FHIR to provide a common implementation and to be built upon when creating further US Realm specific profiles and implementation guides for specific use cases.

The context of US Core within the set of US Realm HL7 FHIR standards is shown in the figure below.

**Figure 1: Context of US Core within the set of HL7 US FHIR standards**
![](relationships.svg)

### Relationship of US Core with Other IGs

#### IG Dependencies

US Core is based on the FHIR R4 specification and relies on these implementation guides:

| | | |
| :--- | :--- | :--- |
| SMART App Launch | 2.2.0 | To support reference in the[SMART on FHIR Obligations and Capabilities](scopes.md)page. |
| Structured Data Capture | 4.0.0 | [US Core QuestionnaireResponse Profile](StructureDefinition-us-core-questionnaireresponse.md)is derived from the[Structured Data Capture (SDC) Questionnaire Response Profile](http://hl7.org/fhir/uv/sdc/StructureDefinition-sdc-questionnaireresponse.html). |

#### Alignment with Other IGs

Other international and national standards were reviewed and considered during the development process to assess the degree of alignment and to facilitate adoption of this standard. These implementation guides include:

| | |
| :--- | :--- |
| [International Patient Access (IPA)](https://hl7.org/fhir/uv/ipa/) | This IG describes how an application acting on behalf of a patient can access information about the patient from a clinical records system using a FHIR based API. The REST API and profiles in this IG were reviewed and considered during development of US Core. US Core is compatible with IPA, e.g. US Core conformant data can be accessed by an IPA conformant client. |
| [International Patient Summary (IPS)](https://hl7.org/fhir/uv/ips/) | The goal of this Implementation Guide is to specify how to represent in HL7 FHIR the International Patient Summary (IPS). An IPS document is an electronic health record extract containing essential healthcare information about a subject of care. US Core is compatible with IPS, e.g. US Core conformant data can be used to generate a patient summary that is conformant to IPS. |

#### Comparison With International IGs

The table below summarizes comparisons between the US Core profiles and the International Patient Access and International Patient Summary Implementation Guides profiles. This comparison evaluates US Core conformance requirements against the key implementation guides, identifying where compliance with US Core satisfies the expectations established by the referenced implementation guides. Compliance in the reverse direction is not guaranteed; for example, a resource that is compliant with an IPA profile may not be compliant with US Core.

As part of profile comparison, the requirements, constraints, and standards specified in a particular FHIR profile are evaluated. These requirements can include mandatory elements, **Must Support** elements, cardinality constraints, data types, terminology bindings, usage rules, extensions, and rules on missing or suppressed data. Detailed comparisons between the FHIR artifacts between US Core and IPA and IPS are provided in the links below:

* [IPA Comparison V1.1.0](ipa-comparison-v1.1.0/index.md)
* [IPS Comparison V2.0.0](ips-comparison-v2.0.0/index.md)

**Legend:**

✔ **Compliant**: A US Core compliant resource meets all requirements of the compared profile.

➕ **Additional requirements**: A US Core compliant resource is compatible, but additional changes may be needed to meet all requirements of the compared profile. Where additional requirements are identified, more information is provided in the sections below.

✘ **Incompatible**: A US Core compliant resource is incompatible with the compared profile. A resource cannot be compliant to both. Where incompatible requirements are identified, more information is provided in the sections below.

— **No equivalent profile**: No equivalent profile in IPA or IPS for comparison. (Note that IPA and IPS profiles with no equivalent profile in US Core are listed in the sections below.)

| | | |
| :--- | :--- | :--- |
| [US Core ADI DocumentReference Profile](StructureDefinition-us-core-adi-documentreference.md) | — | — |
| [US Core AllergyIntolerance Profile](StructureDefinition-us-core-allergyintolerance.md) | ✔ | ➕ |
| [US Core Average Blood Pressure Profile](StructureDefinition-us-core-average-blood-pressure.md) | ➕ | — |
| [US Core BMI Profile](StructureDefinition-us-core-bmi.md) | ✔ | — |
| [US Core Blood Pressure Profile](StructureDefinition-us-core-blood-pressure.md) | ✔ | — |
| [US Core Body Height Profile](StructureDefinition-us-core-body-height.md) | ✔ | — |
| [US Core Body Temperature Profile](StructureDefinition-us-core-body-temperature.md) | ✔ | — |
| [US Core Body Weight Profile](StructureDefinition-us-core-body-weight.md) | ✔ | — |
| [US Core Care Experience Preference Profile](StructureDefinition-us-core-care-experience-preference.md) | ➕ | — |
| [US Core CarePlan Profile](StructureDefinition-us-core-careplan.md) | — | — |
| [US Core CareTeam Profile](StructureDefinition-us-core-careteam.md) | — | — |
| [US Core Condition Encounter Diagnosis Profile](StructureDefinition-us-core-condition-encounter-diagnosis.md) | ✔ | — |
| [US Core Condition Problems and Health Concerns Profile](StructureDefinition-us-core-condition-problems-health-concerns.md) | ✔ | ➕ |
| [US Core Coverage Profile](StructureDefinition-us-core-coverage.md) | — | — |
| [US Core Device Profile](StructureDefinition-us-core-device.md) | — | ✔ |
| [US Core DiagnosticReport Profile for Laboratory Results Reporting](StructureDefinition-us-core-diagnosticreport-lab.md) | — | ➕ |
| [US Core DiagnosticReport Profile for Report and Note Exchange](StructureDefinition-us-core-diagnosticreport-note.md) | — | ➕ |
| [US Core DocumentReference Profile](StructureDefinition-us-core-documentreference.md) | ➕ | — |
| [US Core Encounter Profile](StructureDefinition-us-core-encounter.md) | — | — |
| [US Core FamilyMemberHistory Profile](StructureDefinition-us-core-familymemberhistory.md) | — | — |
| [US Core Goal Profile](StructureDefinition-us-core-goal.md) | — | — |
| [US Core Head Circumference Profile](StructureDefinition-us-core-head-circumference.md) | ✔ | — |
| [US Core Heart Rate Profile](StructureDefinition-us-core-heart-rate.md) | ✔ | — |
| [US Core Immunization Profile](StructureDefinition-us-core-immunization.md) | ✔ | ➕ |
| [US Core Laboratory Result Observation Profile](StructureDefinition-us-core-observation-lab.md) | ✔ | ➕ |
| [US Core Location Profile](StructureDefinition-us-core-location.md) | — | — |
| [US Core Medication Profile](StructureDefinition-us-core-medication.md) | ✔ | ➕ |
| [US Core MedicationDispense Profile](StructureDefinition-us-core-medicationdispense.md) | — | — |
| [US Core MedicationRequest Profile](StructureDefinition-us-core-medicationrequest.md) | ✔ | ➕ |
| [US Core Observation ADI Documentation Profile](StructureDefinition-us-core-observation-adi-documentation.md) | — | — |
| [US Core Observation Clinical Result Profile](StructureDefinition-us-core-observation-clinical-result.md) | ✔ | ➕ |
| [US Core Observation Occupation Profile](StructureDefinition-us-core-observation-occupation.md) | ➕ | — |
| [US Core Observation Pregnancy Intent Profile](StructureDefinition-us-core-observation-pregnancyintent.md) | ✔ | — |
| [US Core Observation Pregnancy Status Profile](StructureDefinition-us-core-observation-pregnancystatus.md) | ✔ | ➕ |
| [US Core Observation Screening Assessment Profile](StructureDefinition-us-core-observation-screening-assessment.md) | ✔ | — |
| [US Core Observation Sexual Orientation Profile](StructureDefinition-us-core-observation-sexual-orientation.md) | ✔ | — |
| [US Core Organization Profile](StructureDefinition-us-core-organization.md) | — | ✔ |
| [US Core Patient Profile](StructureDefinition-us-core-patient.md) | ➕ | ➕ |
| [US Core Pediatric BMI for Age Observation Profile](StructureDefinition-pediatric-bmi-for-age.md) | ✔ | — |
| [US Core Pediatric Head Occipital Frontal Circumference Percentile Profile](StructureDefinition-head-occipital-frontal-circumference-percentile.md) | ✔ | — |
| [US Core Pediatric Weight for Height Observation Profile](StructureDefinition-pediatric-weight-for-height.md) | ✔ | — |
| [US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md) | ✔ | ➕ |
| [US Core PractitionerRole Profile](StructureDefinition-us-core-practitionerrole.md) | ✔ | ✔ |
| [US Core Procedure Profile](StructureDefinition-us-core-procedure.md) | — | ➕ |
| [US Core Provenance Profile](StructureDefinition-us-core-provenance.md) | — | — |
| [US Core Pulse Oximetry Profile](StructureDefinition-us-core-pulse-oximetry.md) | ✔ | — |
| [US Core QuestionnaireResponse Profile](StructureDefinition-us-core-questionnaireresponse.md) | — | — |
| [US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) | — | — |
| [US Core Respiratory Rate Profile](StructureDefinition-us-core-respiratory-rate.md) | ✔ | — |
| [US Core ServiceRequest Profile](StructureDefinition-us-core-servicerequest.md) | — | — |
| [US Core Simple Observation Profile](StructureDefinition-us-core-simple-observation.md) | ➕ | ➕ |
| [US Core Smoking Status Observation Profile](StructureDefinition-us-core-smokingstatus.md) | ➕ | ➕ |
| [US Core Specimen Profile](StructureDefinition-us-core-specimen.md) | — | ➕ |
| [US Core Treatment Intervention Preference Profile](StructureDefinition-us-core-treatment-intervention-preference.md) | ➕ | — |
| [US Core Vital Signs Profile](StructureDefinition-us-core-vital-signs.md) | ✔ | — |

##### Additional requirements in IPA

The following US Core resources are compatible to the IPA profiles, but the IPA profile(s) contain additional requirements which are listed below. Changes may be needed to meet all the IPA profile requirements. Implementers are advised to note that some code changes may be required to support these profiles.

1. [US Core ADI DocumentReference Profile](StructureDefinition-us-core-adi-documentreference.md)Additional requirements in [IPA DocumentReference](http://hl7.org/fhir/uv/IPA/StructureDefinition/IPA-documentreference):
* `DocumentReference.content.attachment.contentType` Element minimum cardinalities differ: '1' vs '0'
* `DocumentReference.context` Elements differ in definition for mustSupport: 'true' vs 'false'
* `DocumentReference.context.encounter` Elements differ in definition for mustSupport: 'true' vs 'false'
* `DocumentReference.context.encounter` Element maximum cardinalities differ: '1' vs '*'
* `DocumentReference.context.period` Elements differ in definition for mustSupport: 'true' vs 'false'

1. [US Core DocumentReference Profile](StructureDefinition-us-core-documentreference.md)Additional requirements in [IPA DocumentReference](http://hl7.org/fhir/uv/IPA/StructureDefinition/IPA-documentreference):
* `DocumentReference.content.attachment.contentType` Element minimum cardinalities differ: '1' vs '0'

1. [US Core Average Blood Pressure Profile](StructureDefinition-us-core-average-blood-pressure.md)Additional requirements in [IPA Observation](http://hl7.org/fhir/uv/IPA/StructureDefinition/IPA-observation)
* `Observation.value[x]` Elements differ in definition for mustSupport: 'true' vs 'false'
* `Observation.value[x]` Element maximum cardinalities differ: '1' vs '0'
* `Observation.dataAbsentReason` Elements differ in definition for mustSupport: 'true' vs 'false'

1. [US Core Care Experience Preference Profile](StructureDefinition-us-core-care-experience-preference.md), [US Core Simple Observation Profile](StructureDefinition-us-core-simple-observation.md), [US Core Smoking Status Observation Profile](StructureDefinition-us-core-smokingstatus.md), [US Core Treatment Intervention Preference Profile](StructureDefinition-us-core-treatment-intervention-preference.md)Additional requirements in [IPA Observation](http://hl7.org/fhir/uv/IPA/StructureDefinition/IPA-observation):
* `Observation.dataAbsentReason` Elements differ in definition for mustSupport: 'true' vs 'false'

1. [US Core Observation ADI Documentation Profile](StructureDefinition-us-core-observation-adi-documentation.md), [US Core Observation Occupation Profile](StructureDefinition-us-core-observation-occupation.md)Additional requirements in [IPA Observation](http://hl7.org/fhir/uv/IPA/StructureDefinition/IPA-observation):
* `Observation.value[x]` Elements differ in definition for mustSupport: 'true' vs 'false'
* `Observation.dataAbsentReason` Elements differ in definition for mustSupport: 'true' vs 'false'

1. [US Core Patient Profile](StructureDefinition-us-core-patient.md)Additional requirements in [IPA Patient](http://hl7.org/fhir/uv/IPA/StructureDefinition/IPA-patient):
* `Patient.active` Element minimum cardinalities differ: '1' vs '0'
* `Patient.active` Elements differ in definition for mustSupport: 'true' vs 'false'
* `Patient.gender` Elements differ in definition for mustSupport: 'true' vs 'false'
* `Patient.link` Element maximum cardinalities differ: '1' vs '*' (:thinking_face: a technical error in IPA profile)
* `Patient.link` Elements differ in definition for mustSupport: 'true' vs 'false'

###### Missing Data

US Core compliant resources are compliant with IPA requirements for Missing Data.

###### Suppressed Data

IPA does not include requirements for Suppressed Data.

###### Additional profiles in IPA

This version of US Core has no equivalent profile for the following IPA profiles:

* [IPA-MedicationStatement](https://hl7.org/fhir/uv/ipa/STU1.1//StructureDefinition-ipa-medicationstatement.html)

##### Additional requirements in IPS

The following US Core resources are compatible to the IPS profiles, but the IPS profile(s) contain additional requirements which are listed below. Changes may be needed to meet all the IPS profile requirements. Implementers are advised to note that some code changes may be required to support these profiles.

1. [US Core AllergyIntolerance Profile](StructureDefinition-us-core-allergyintolerance.md)Additional requirements in [IPS AllergyIntolerance](http://hl7.org/fhir/uv/ips/StructureDefinition/AllergyIntolerance-uv-ips):
* `AllergyIntolerance.patient.reference` Element minimum cardinalities differ: '1' vs '0'
* `AllergyIntolerance.type` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `AllergyIntolerance.onset[x]` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `AllergyIntolerance.reaction.severity` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `AllergyIntolerance.code.coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `AllergyIntolerance.code.coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `AllergyIntolerance.code.coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `AllergyIntolerance.code.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'

1. [US Core Condition Problems and Health Concerns Profile](StructureDefinition-us-core-condition-problems-health-concerns.md)Additional requirements in [IPS Condition](http://hl7.org/fhir/uv/ips/StructureDefinition/Condition-uv-ips):
* `Condition.subject.reference` Element minimum cardinalities differ: '1' vs '0'
* `Condition.clinicalStatus.coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Condition.clinicalStatus.coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Condition.clinicalStatus.coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Condition.clinicalStatus.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Condition.category.coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Condition.category.coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Condition.category.coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Condition.category.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Condition.severity` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Condition.severity.coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Condition.severity.coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Condition.severity.coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Condition.severity.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Condition.code.coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Condition.code.coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Condition.code.coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Condition.code.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'

1. [US Core Device Profile](StructureDefinition-us-core-device.md)Additional requirements in [IPS Device](http://hl7.org/fhir/uv/ips/StructureDefinition/Device-uv-ips):
* `Device.type.coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Device.type.coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Device.type.coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Device.type.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'

1. [US Core DiagnosticReport Profile for Report and Note Exchange](StructureDefinition-us-core-diagnosticreport-note.md) and [US Core DiagnosticReport Profile for Laboratory Results Reporting](StructureDefinition-us-core-diagnosticreport-lab.md)Additional requirements in [IPS DiagnosticReport](http://hl7.org/fhir/uv/ips/StructureDefinition/DiagnosticReport-uv-ips):
* `DiagnosticReport.subject.reference` Element minimum cardinalities differ: '1' vs '0'
* `DiagnosticReport.effective[x]` Element minimum cardinalities differ: '1' vs '0'
* `DiagnosticReport.code.coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `DiagnosticReport.code.coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `DiagnosticReport.code.coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `DiagnosticReport.code.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'

1. [US Core Immunization Profile](StructureDefinition-us-core-immunization.md)Additional requirements in [IPS Immunization](http://hl7.org/fhir/uv/ips/StructureDefinition/Immunization-uv-ips):
* `Immunization.patient.reference` Element minimum cardinalities differ: '1' vs '0'
* `Immunization.vaccineCode.coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Immunization.vaccineCode.coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Immunization.vaccineCode.coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Immunization.vaccineCode.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'

1. [US Core Medication Profile](StructureDefinition-us-core-medication.md)Additional requirements in [IPS Medication](http://hl7.org/fhir/uv/ips/StructureDefinition/Medication-uv-ips):
* `Medication.code.coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Medication.code.coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Medication.code.coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Medication.code.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Medication.form` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Medication.form.coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Medication.form.coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Medication.form.coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Medication.form.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Medication.ingredient` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Medication.ingredient.item[x]` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Medication.ingredient.item[x].coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Medication.ingredient.item[x].coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Medication.ingredient.item[x].coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Medication.ingredient.item[x].text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Medication.ingredient.strength` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'

1. [US Core MedicationRequest Profile](StructureDefinition-us-core-medicationrequest.md)Additional requirements in [IPS MedicationRequest](http://hl7.org/fhir/uv/ips/StructureDefinition/MedicationRequest-uv-ips):
* `MedicationRequest.medication[x].coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `MedicationRequest.medication[x].coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `MedicationRequest.medication[x].coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `MedicationRequest.medication[x].text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `MedicationRequest.subject.reference` Element minimum cardinalities differ: '1' vs '0'

1. [US Core Observation Pregnancy Status Profile](StructureDefinition-us-core-observation-pregnancystatus.md)Additional requirements in [IPS Observation Pregnancy Status](http://hl7.org/fhir/uv/ips/StructureDefinition/Observation-pregnancy-status-uv-ips):
* `Observation.code.coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.code.coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.code.coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.code.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.subject.reference` Element minimum cardinalities differ: '1' vs '0'
* `Observation.bodySite` Element maximum cardinalities differ: '0' vs '*'
* `Observation.specimen` Element maximum cardinalities differ: '0' vs '*'
* `Observation.device` Element maximum cardinalities differ: '0' vs '*'
* `Observation.referenceRange` Element maximum cardinalities differ: '0' vs '*'
* `Observation.hasMember` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.hasMember.reference` Element minimum cardinalities differ: '1' vs '0'
* `Observation.hasMember.reference` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.component` Element maximum cardinalities differ: '0' vs '*'

1. [US Core Observation Clinical Result Profile](StructureDefinition-us-core-observation-clinical-result.md) and [US Core Laboratory Result Observation Profile](StructureDefinition-us-core-observation-lab.md)Additional requirements in [IPS Observation Results - Laboratory/Pathology](http://hl7.org/fhir/uv/ips/StructureDefinition/Observation-results-laboratory-pathology-uv-ips):
* `Observation.status` Element differ in valueset: 'http://hl7.org/fhir/uv/ips/ValueSet/results-status-uv-ips (required)' vs 'http://hl7.org/fhir/ValueSet/observation-status (required)'
* `Observation.category.coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.category.coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.category.coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.category.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.code.coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.code.coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.code.coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.code.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.subject.reference` Element minimum cardinalities differ: '1' vs '0'
* `Observation.effective[x]` Element minimum cardinalities differ: '1' vs '0'
* `Observation.performer` Element minimum cardinalities differ: '1' vs '0'
* `Observation.valueCodeableConcept.coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.valueCodeableConcept.coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.valueCodeableConcept.coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.valueCodeableConcept.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.component` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'

1. [US Core Observation Clinical Result Profile](StructureDefinition-us-core-observation-clinical-result.md)Additional requirements in [IPS Observation Results - Radiology](http://hl7.org/fhir/uv/ips/StructureDefinition/Observation-results-radiology-uv-ips):
* `Observation.category:radiology` Element minimum cardinalities differ: '1' vs '0'
* `Observation.category:radiology` Element maximum cardinalities differ: '1' vs '*'
* `Observation.code.coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.code.coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.code.coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.code.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.subject.reference` Element minimum cardinalities differ: '1' vs '0'
* `Observation.effective[x]` Element minimum cardinalities differ: '1' vs '0'
* `Observation.performer` Element minimum cardinalities differ: '1' vs '0'
* `Observation.component` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'

1. [US Core Simple Observation Profile](StructureDefinition-us-core-simple-observation.md)Additional requirements in [IPS Observation Alcohol Use](http://hl7.org/fhir/uv/ips/StructureDefinition/Observation-alcoholuse-uv-ips):
* `Observation.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.code.coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.code.coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.code.coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.code.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.subject.reference` Element minimum cardinalities differ: '1' vs '0'
* `Observation.effective[x]` Element minimum cardinalities differ: '1' vs '0'
* `Observation.component` Element maximum cardinalities differ: '0' vs '*'

1. [US Core Smoking Status Observation Profile](StructureDefinition-us-core-smokingstatus.md)Additional requirements in [IPS Observation Tobacco Use](http://hl7.org/fhir/uv/ips/StructureDefinition/Observation-tobaccouse-uv-ips):
* `Observation.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.code.coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.code.coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.code.coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.code.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Observation.subject.reference` Element minimum cardinalities differ: '1' vs '0'
* `Observation.component` Element maximum cardinalities differ: '0' vs '*'

1. [US Core Patient Profile](StructureDefinition-us-core-patient.md)Additional requirements in [IPS Patient](http://hl7.org/fhir/uv/ips/StructureDefinition/Patient-uv-ips):
* `Patient.name.use` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Patient.name.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Patient.telecom` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Patient.gender` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Patient.birthDate` Element minimum cardinalities differ: '1' vs '0'
* `Patient.generalPractitioner` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'

1. [US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)Additional requirements in [IPS Practitioner](http://hl7.org/fhir/uv/ips/StructureDefinition/Practitioner-uv-ips):
* `Practitioner.name.given` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'

1. [US Core Procedure Profile](StructureDefinition-us-core-procedure.md)Additional requirements in [IPS Procedure](http://hl7.org/fhir/uv/ips/StructureDefinition/Procedure-uv-ips):
* `Procedure.code.coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Procedure.code.coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Procedure.code.coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Procedure.code.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Procedure.subject.reference` Element minimum cardinalities differ: '1' vs '0'
* `Procedure.performed[x]` Element minimum cardinalities differ: '1' vs '0'

1. [US Core Specimen Profile](StructureDefinition-us-core-specimen.md)Additional requirements in [IPS Specimen](http://hl7.org/fhir/uv/ips/StructureDefinition/Specimen-uv-ips):
* `Specimen.type.coding` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Specimen.type.coding.system` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Specimen.type.coding.code` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Specimen.type.text` Element differ in definition for mustSupport/Obligations: 'true' vs 'false'
* `Specimen.subject.reference` Element minimum cardinalities differ: '1' vs '0'

###### Missing Data

US Core compliant resources are compliant with IPS requirements for Missing Data.

###### Suppressed Data

IPS does not include requirements for Suppressed Data.

###### Additional profiles in IPS

This version of US Core has no equivalent profile for the following IPS profiles:

* [Bundle (IPS)](https://hl7.org/fhir/uv/ips/StructureDefinition-Bundle-uv-ips.html)
* [Composition (IPS)](https://hl7.org/fhir/uv/ips/StructureDefinition-Composition-uv-ips.html)
* [DeviceUseStatement (IPS)](https://hl7.org/fhir/uv/ips/StructureDefinition-DeviceUseStatement-uv-ips.html)
* [Flag - Alert (IPS)](https://hl7.org/fhir/uv/ips/StructureDefinition-Flag-alert-uv-ips.html)
* [ImagingStudy (IPS)](https://hl7.org/fhir/uv/ips/StructureDefinition-ImagingStudy-uv-ips.html)
* [MedicationStatement (IPS)](https://hl7.org/fhir/uv/ips/StructureDefinition-MedicationStatement-uv-ips.html)
* [Observation Pregnancy - Expected Delivery Date (IPS)](https://hl7.org/fhir/uv/ips/StructureDefinition-Observation-pregnancy-edd-uv-ips.html)
* [Observation Pregnancy - Outcome (IPS)](https://hl7.org/fhir/uv/ips/StructureDefinition-Observation-pregnancy-outcome-uv-ips.html)

