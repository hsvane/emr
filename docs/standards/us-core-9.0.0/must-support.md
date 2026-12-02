# Must Support - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Conformance**](conformance.md)
* **Must Support**

## Must Support

| |
| :--- |
| *Page standards status:*[Trial-use](http://hl7.org/fhir/R4/versions.html#std-process) |

The Profile elements consist of **Mandatory**, **Must Support**, and **Additional USCDI Requirements** elements. The sections below define the Server and Client expectations for processing these elements and illustrate how they are displayed and documented.

### Mandatory Elements

**Mandatory** elements have a minimum cardinality of 1 (min=1). When an element is Mandatory, the data is expected always to be present. However, very rarely it may be missing, and the [Missing Data](general-requirements.md#missing-data) section and the next section provide guidance when the data is missing. The convention in this guide is to mark all min=1 elements as Must Support unless they are nested under an optional element. An example of this is [`CarePlan.status`](http://hl7.org/fhir/R4/careplan.html).

### Must Support Elements

For querying and reading US Core Profiles, **Must Support** on any profile data element **SHALL** be interpreted as follows (see the [US Core Roadmap](us-core-roadmap.md#us-core-roadmap) page for writing and updating US Core Profiles):

* US Core Responders **SHALL** be capable of populating all data elements as part of the query results specified by the [US Core Server CapabilityStatement](CapabilityStatement-us-core-server.md).[§](requirements.md#CONF-0075)
* US Core Requestors **SHALL** be capable of processing resource instances containing the data elements without generating an error or causing the application to fail.[§](requirements.md#CONF-0076) This processing might result in a determination not to use the resource if the resource content does not meet business requirements.
* When information on a particular data element is not present, and the reason for absence is unknown, US Core Responders **SHALL NOT** include the data elements in the resource instance returned as part of the query results.[§](requirements.md#CONF-0078)
* When querying US Core Responders, US Core Requestors **SHALL** interpret missing data elements within resource instances as data not present in the US Core Responder's system.[§](requirements.md#CONF-0079)
* When information on a particular data element is missing or suppressed, refer to the guidance for [Missing Data](general-requirements.md#missing-data) and [Suppressed Data](general-guidance.md#suppressed-data). In cases where information on a specific data element is missing, **and** the US Core Responder knows the precise reason for the absence of data (other than suppressed data), US Core Responders **SHOULD** send the reason for the missing information.[§](requirements.md#CONF-0080) This is done by following the same methodology outlined in the [Missing Data](general-requirements.md#missing-data) section but using the appropriate reason code instead of `unknown`.[§](requirements.md#CONF-0081)
* US Core Requestors **SHALL** be able to process resource instances containing data elements asserting missing information.[§](requirements.md#CONF-0082)

The terms **US Core Responder** Actor and **US Core Requestor Actor** are used throughout the guide and typically refer to a Server or a Client.

Readers are advised to understand [FHIR Terminology](http://hl7.org/fhir/R4/terminologies.html) requirements, [FHIR RESTful API](http://hl7.org/fhir/R4/http.html) based on the HTTP protocol, [FHIR Data Types](http://hl7.org/fhir/R4/datatypes.html), [FHIR Search](http://hl7.org/fhir/R4/search.html), and [FHIR Resource](http://hl7.org/fhir/R4/resource.html) formats before implementing US Core requirements.

#### US Core Must Support Summaries

The following summary tables may be useful to testers and analysts to review the **Must Support** and **Mandatory** elements across profiles.

* All the profile information for the US Core Implementation Guide is represented in a single CSV or Excel file. 
* [CSV](all-profiles.csv)
* [Excel](all-profiles.xlsx)
 
* The [Observation Summary Table](observation-summary.md) compares **Must Support** Elements across all the US Core Observation Profiles.
* The [Must Support - Resource References](#must-support---resource-references) section below lists all the **Must Support** references to other US Core Profiles and FHIR resources for each US Core Profile.

### Additional USCDI Requirements

The US Core Profiles include requirements from the [U.S. Core Data for Interoperability (USCDI)](https://www.healthit.gov/isa/united-states-core-data-interoperability-uscdi). See the [USCDI](uscdi.md) page for more information about the US Core and USCDI relationship and a mapping between US Core Profiles and the USCDI Data Classes and Elements. Some US Core Profile elements needed to represent USCDI Data Elements for [ONC Health IT Certification](https://www.healthit.gov/topic/certification-ehrs/about-onc-health-it-certification-program) (g(10) certification) are not **Mandatory** or **Must Support** because many non-certifying implementers do not need them for their use cases. US Core designates these elements as **Additional USCDI Requirements**.

Implementers seeking ONC certification **SHALL** interpret **Additional USCDI Requirements** as **Must Support** elements as documented above and below;[§](requirements.md#CONF-0083),[§](requirements.md#CONF-0084) otherwise, they are considered optional.[§](requirements.md#CONF-0085),[§](requirements.md#CONF-0086) All **Mandatory**, **Must Support**, or **Additional USCDI Requirements** are within the scope of ONC Health IT Certification. Only simple and complex data elements are defined as **Additional USCDI Requirements**. The **Must Support** sections below document how the conformance rules are displayed and applied.

The table below lists the **Additional USCDI Requirements** and their corresponding Profiles and FHIR elements.

| | | |
| :--- | :--- | :--- |
| A Communication Language | [US Core Patient Profile](StructureDefinition-us-core-patient.md) | `Patient.communication` |
| An Interpreter Needed Flag | [US Core Patient Profile](StructureDefinition-us-core-patient.md) | `Patient.extension:interpreterRequired` |
| An Interpreter Needed Flag | [US Core Encounter Profile](StructureDefinition-us-core-encounter.md) | `Encounter.extension:interpreterRequired` |
| A Race | [US Core Patient Profile](StructureDefinition-us-core-patient.md) | `Patient.extension:race` |
| An Ethnicity | [US Core Patient Profile](StructureDefinition-us-core-patient.md) | `Patient.extension:ethnicity` |
| A Tribal Affiliation | [US Core Patient Profile](StructureDefinition-us-core-patient.md) | `Patient.extension:tribalAffiliation` |
| A Sex | [US Core Patient Profile](StructureDefinition-us-core-patient.md) | `Patient.extension:sex` |
| Date Of Death | [US Core Patient Profile](StructureDefinition-us-core-patient.md) | `Patient.deceased[x]` |
| Address Use | [US Core Patient Profile](StructureDefinition-us-core-patient.md) | `Patient.address.use` |
| Address Period | [US Core Patient Profile](StructureDefinition-us-core-patient.md) | `Patient.address.period` |
| Previous Name | [US Core Patient Profile](StructureDefinition-us-core-patient.md) | `Patient.name.use` |
| Name Period | [US Core Patient Profile](StructureDefinition-us-core-patient.md) | `Patient.name.period` |
| Suffix | [US Core Patient Profile](StructureDefinition-us-core-patient.md) | `Patient.name.suffix` |
| A Reason Or Indication For Referral Or Consultation | [US Core ServiceRequest Profile](StructureDefinition-us-core-servicerequest.md) | `ServiceRequest.reasonCode` |
| A Reason Or Indication For Referral Or Consultation | [US Core ServiceRequest Profile](StructureDefinition-us-core-servicerequest.md) | `ServiceRequest.reasonReference` |
| A Reason Or Indication For Referral Or Consultation | [US Core Procedure Profile](StructureDefinition-us-core-procedure.md) | `Procedure.performer` |
| A Reason Or Indication For Referral Or Consultation | [US Core Procedure Profile](StructureDefinition-us-core-procedure.md) | `Procedure.performer.actor` |
| A Reason Or Indication For Referral Or Consultation | [US Core Procedure Profile](StructureDefinition-us-core-procedure.md) | `Procedure.reasonCode` |
| A Reason Or Indication For Referral Or Consultation | [US Core Procedure Profile](StructureDefinition-us-core-procedure.md) | `Procedure.reasonReference` |
| The Reason Or Indication For The Prescription | [US Core MedicationRequest Profile](StructureDefinition-us-core-medicationrequest.md) | `MedicationRequest.reasonCode` |
| The Reason Or Indication For The Prescription | [US Core MedicationRequest Profile](StructureDefinition-us-core-medicationrequest.md) | `MedicationRequest.reasonReference` |
| Medication Adherence | [US Core MedicationRequest Profile](StructureDefinition-us-core-medicationrequest.md) | `MedicationRequest.extension:medicationAdherence` |
| A Reference To The Request For The Procedure | [US Core Procedure Profile](StructureDefinition-us-core-procedure.md) | `Procedure.basedOn` |
| US Core Document Category | [US Core DocumentReference Profile](StructureDefinition-us-core-documentreference.md) | `DocumentReference.category:uscore` |
| References To An Associated Survey, Assessment, Or Screening Tool | [US Core Simple Observation Profile](StructureDefinition-us-core-simple-observation.md) | `Observation.derivedFrom` |
| Specimen Source Site | [US Core Specimen Profile](StructureDefinition-us-core-specimen.md) | `Specimen.collection` |
| Specimen Source Site | [US Core Specimen Profile](StructureDefinition-us-core-specimen.md) | `Specimen.collection.bodySite` |
| Specimen Condition Acceptability | [US Core Specimen Profile](StructureDefinition-us-core-specimen.md) | `Specimen.condition` |
| Health Status Assessments | [US Core Simple Observation Profile](StructureDefinition-us-core-simple-observation.md) | `Observation.category:us-core` |
| Health Status Assessments | [US Core Observation Screening Assessment Profile](StructureDefinition-us-core-observation-screening-assessment.md) | `Observation.category:screening-assessment` |
| Health Status Assessments | [US Core Condition Problems and Health Concerns Profile](StructureDefinition-us-core-condition-problems-health-concerns.md) | `Condition.category:screening-assessment` |
| Pregnancy Status | [US Core Observation Pregnancy Intent Profile](StructureDefinition-us-core-observation-pregnancyintent.md) | `Observation.performer` |
| Pregnancy Status | [US Core Observation Pregnancy Status Profile](StructureDefinition-us-core-observation-pregnancystatus.md) | `Observation.performer` |
| Provenance Author | [US Core AllergyIntolerance Profile](StructureDefinition-us-core-allergyintolerance.md) | `AllergyIntolerance.recorder` |
| Provenance Author | [US Core Care Experience Preference Profile](StructureDefinition-us-core-care-experience-preference.md) | `Observation.performer` |
| Provenance Author | [US Core CarePlan Profile](StructureDefinition-us-core-careplan.md) | `CarePlan.contributor` |
| Provenance Author | [US Core Condition Encounter Diagnosis Profile](StructureDefinition-us-core-condition-encounter-diagnosis.md) | `Condition.recorder` |
| Provenance Author | [US Core Condition Problems and Health Concerns Profile](StructureDefinition-us-core-condition-problems-health-concerns.md) | `Condition.recorder` |
| Provenance Author | [US Core Observation Occupation Profile](StructureDefinition-us-core-observation-occupation.md) | `Observation.performer` |
| Provenance Author | [US Core Treatment Intervention Preference Profile](StructureDefinition-us-core-treatment-intervention-preference.md) | `Observation.performer` |
| Orders | [US Core ServiceRequest Profile](StructureDefinition-us-core-servicerequest.md) | `ServiceRequest.code.text` |
| Laboratory Tests | [US Core Laboratory Result Observation Profile](StructureDefinition-us-core-observation-lab.md) | `Observation.code.text` |
| Care Plan | [US Core CarePlan Profile](StructureDefinition-us-core-careplan.md) | `CarePlan.addresses` |
| Family Health History | [US Core FamilyMemberHistory Profile](StructureDefinition-us-core-familymemberhistory.md) | `FamilyMemberHistory.extension:recorder` |
| Unique Device Identifier | [US Core Device Profile](StructureDefinition-us-core-device.md) | `Device.udiCarrier` |
| Unique Device Identifier | [US Core Device Profile](StructureDefinition-us-core-device.md) | `Device.distinctIdentifier` |
| Unique Device Identifier | [US Core Device Profile](StructureDefinition-us-core-device.md) | `Device.manufactureDate` |
| Unique Device Identifier | [US Core Device Profile](StructureDefinition-us-core-device.md) | `Device.expirationDate` |
| Unique Device Identifier | [US Core Device Profile](StructureDefinition-us-core-device.md) | `Device.lotNumber` |
| Unique Device Identifier | [US Core Device Profile](StructureDefinition-us-core-device.md) | `Device.serialNumber` |

#### Communicating Additional USCDI Requirements for Certifying Systems

Throughout the rest of the specification, the term "Certifying System" will be used consistently to refer to such systems seeking ONC certification, distinguishing them from other implementers (e.g., non-certifying systems) that may treat Additional USCDI Requirements as optional. To communicate when **Additional USCDI Requirements** elements are in a US Core profile:

1. The profiles page includes an "Additional USCDI Requirements" listing the elements under the "Mandatory and**Must Support**Data Elements" section.
1. The computable[US Core USCDI Requirement Extension](StructureDefinition-uscdi-requirement.md)is added to each element in the profile's[StructureDefinition](http://hl7.org/fhir/R4/structuredefinition.html).
1. The formal view of the profile content displays "**ADDITIONAL USCDI:**" in the element's short description (see below for examples).

### Presentation of Must Support, Mandatory, and USCDI Requirement Elements in the Formal Profile Views

On each profile page, several different formal views of the US Core Profile contents are displayed in a tree format under tabs labeled "Differential Table", "Snapshot Table", and "Key Elements Table". Several examples below illustrate the presentation of **Must Support** elements and their rules. Except where noted, the same rules apply for the **Additional USCDI Requirements** for Certifying Systems.

#### Differential Table View

Elements with a cardinality starting with "1" under the column header, "Card." (e.g., 1..1) are **Mandatory** elements. Elements labeled **Must Support** in the "Differential Table" view are flagged with an S. Elements with the label "**ADDITIONAL USCDI:**" under the header "Description and Constraints" are **Additional USCDI Requirements**. Figure 1 illustrates an example of this:

**Figure 1: Differential Table View**
![](Must_Support_Differential_View.png)

#### Key Elements Table View

The "Key Elements Table" view consists of:

1. All the**Mandatory**,**Must Support**, and**Additional USCDI Requirements**elements in the differential view
1. Any**Mandatory**,**Must Support**, and**Additional USCDI Requirements**elements inherited from a US Core Profile or other profile from which it is derived. (e.g., the[US Core Body Height Profile](StructureDefinition-us-core-body-height.md)is based on the[US Core Vital Signs Profile](StructureDefinition-us-core-vital-signs.md), and the[US Core QuestionnaireResponse Profile](StructureDefinition-us-core-questionnaireresponse.md)is based on the[Structured Data Capture (SDC) Questionnaire Response Profile](http://hl7.org/fhir/uv/sdc/StructureDefinition-sdc-questionnaireresponse.html))
1. any**Mandatory**or[modifier elements](general-requirements.md#modifier-elements)not in 1. or 2.

This view includes the same flags and labels described in Differential Table View:

**Figure 2: Key Elements Table View**
![](Must_Support_Key_View.png)

#### Snapshot Table View

The "Snapshot Table" view in Figure 3 view consists of:

1. all the**Mandatory**,**Must Support**, and**Additional USCDI Requirements**elements in the differential view
1. any inherited**Mandatory**,**Must Support**, and**Additional USCDI Requirements**elements from a US Core or other profile upon which it is based. (e.g.,[US Core Body Height Profile](StructureDefinition-us-core-body-height.md)based on[Vital Signs Profile](http://hl7.org/fhir/R4/observation-vitalsigns.html)or[US Core QuestionnaireResponse Profile](StructureDefinition-us-core-questionnaireresponse.md)based on[Structured Data Capture (SDC) Questionnaire Response Profile](http://hl7.org/fhir/uv/sdc/StructureDefinition-sdc-questionnaireresponse.html))
1. any base FHIR elements not in 1. or 2.

This view includes the same flags and labels as described in Differential Table View:

**Figure 3: Snapshot Table View**
![](Must_Support_Snapshot_View.png)

#### Defined Pattern Elements

The StructureDefinitions define the US Core Profiles and the [ElementDefinition.pattern](http://hl7.org/fhir/R4/elementdefinition-definitions.html#ElementDefinition.pattern_x_), used almost exclusively for the CodeableConcept and Coding datatypes. If an element is marked as **Must Support** and defined by a pattern, then the pattern defines the elements **and** element values that the Server **SHALL** be capable of providing.[§](requirements.md#CONF-0087) If an element is marked as **Additional USCDI** and defined by a pattern, then the pattern defines the elements **and** element values that the Certifying System **SHALL** be capable of providing.[§](requirements.md#CONF-0801)

For example, the [US Core DiagnosticReport Profile for Laboratory Results Reporting](StructureDefinition-us-core-diagnosticreport-lab.md) category element is defined with a pattern requiring fixed values in `DiagnosticReport.category.coding.system` and `DiagnosticReport.category.coding.code` for a Coding element. When claiming conformance to this profile:

* US Core Responders **SHALL** provide these values in a `DiagnosticReport.category`
* US Core Requestors **SHALL** be capable of processing these values in `DiagnosticReport.category`

**Figure 4: US Core DiagnosticReport.category**
![](Must_Support_DiagnosticReport_category.png)

#### Must Support - Primitive Elements

Primitive elements are single elements with a primitive value. If they are marked as **Must Support**, then the Server **SHALL** be capable of providing the element value to meet the **Must Support** requirement.[§](requirements.md#CONF-0090) If they are marked as **Additional USCDI**, then the Certifying System **SHALL** be capable of providing the element value to meet the **Additional USCDI** requirement.[§](requirements.md#CONF-0802)

For example, the [US Core DiagnosticReport Profile for Laboratory Results Reporting](StructureDefinition-us-core-diagnosticreport-lab.md) issued element is a primitive `instant` datatype. Therefore, when claiming conformance to this profile:

* US Core Responders **SHALL** be capable of providing a value in a `DiagnosticReport.issued`[§](requirements.md#CONF-0091)
* US Core Requestors **SHALL** be capable of processing the value in `DiagnosticReport.issued`[§](requirements.md#CONF-0092)

**Figure 5: US Core DiagnosticReport.issued**
![](Must_Support_DiagnosticReport_issued.png)

#### Must Support - Complex Elements

Complex elements are composed of primitive and other complex elements. Note that coded elements (`CodeableConcept`, `Coding`, and `code` datatypes) also have additional binding rules documented in the [Coded Elements](general-requirements.md#using-codes-in-us-core-profiles) section.

For any complex element marked as **Must Support**, the Server **SHALL** be capable of providing at least one of the sub-element values.[§](requirements.md#CONF-0093) If any sub-element is marked as **Must Support**, it **SHALL** also meet the **Must Support** requirements and satisfy the **Must Support** requirements for the parent element.[§](requirements.md#CONF-0094)

For any complex element marked as **Additional USCDI**, the Certifying System **SHALL** be capable of providing at least one of the sub-element values.[§](requirements.md#CONF-0803) If any sub-element is marked as **Additional USCDI**, it must also meet the **Additional USCDI** requirements and satisfy the **Additional USCDI** requirements for the parent element.[§](requirements.md#CONF-0804)

For example, the [US Core DiagnosticReport Profile for Report and Note exchange](StructureDefinition-us-core-diagnosticreport-note.md) `presentedForm` element is labeled **Must Support** and has no **Must Support** sub-elements. When claiming conformance to this profile:

* US Core Responders **SHALL** be capable of providing a value in `DiagnosticReport.presentedForm` sub-element.[§](requirements.md#CONF-0097)
* US Core Requestors **SHALL** be capable of processing the value in `DiagnosticReport.presentedForm`.[§](requirements.md#CONF-0098)

**Figure 6: US Core DiagnosticReport.presentedForm**
![](Must_Support_DiagnosticReport_presentedForm.png)

For example, the [US Core Patient Profile](StructureDefinition-us-core-patient.md) `name` element is labeled **Must Support** and has **Must Support** sub-elements "family" and "given". When claiming conformance to this profile:

* US Core Responders **SHALL** be capable of providing a value in `Patient.name.family` and `Patient.name.given`.[§](requirements.md#CONF-0099)
* US Core Requestors **SHALL** be capable of processing the value in `Patient.name.family` and `Patient.name.given`.[§](requirements.md#CONF-0100)

**Figure 7: US Core Patient.name**
![](Must_Support_Patient_name.png)

On the other hand, if any sub-element is marked as **Must Support** or **Additional USCDI** and the parent element is not, there is **no expectation** that you must support the parent.[§](requirements.md#CONF-0095) However, if the parent element is present in an instance, Servers **SHALL** support the sub-element(s) marked as **Must Support** and Certifying System **SHALL** support the sub-elements labeled as **Additional USCDI**.[§](requirements.md#CONF-0096),[§](requirements.md#CONF-0805)

For example, the [US Core Patient Profile](StructureDefinition-us-core-patient.md) `telecom` element is not labeled **Must Support**, but `telecom.system`, `telecom.value`, `telecom.use` are. When claiming conformance to this profile:

* **If** US Core Responders support `Patient.telecom`, they **SHALL** be capable of providing values in `Patient.telecom.system` , `Patient.telecom.value`, and `Patient.telecom.use`.
* US Core Requestors **SHALL** be capable of processing the values in `Patient.telecom`.

**Figure 8: US Core Patient.telecom**
![](Must_Support_Patient_telecom.png)

Systems **MAY** support the other elements, but this is not a requirement of US Core.[§](requirements.md#CONF-0101),[§](requirements.md#CONF-0102)

#### Must Support - Resource References

This section documents additional **Must Support** requirements for the [Reference](http://hl7.org/fhir/R4/references.html) type element.

##### Must Support Targets for US Core Profiles

When a Reference type element is labeled as **Must Support** and has a single target profile referenced, the target profile **SHALL** be supported.[§](requirements.md#CONF-0808) When a Reference type element is labeled as **Additional USCDI** and has a single target profile referenced, the target profile **SHALL** be supported for Certifying Systems.[§](requirements.md#CONF-0809)

For example, the [US Core AllergyIntolerance Profile](StructureDefinition-us-core-allergyintolerance.md) patient is labeled **Must Support**. When claiming conformance to this profile:

* US Core Responders **SHALL** be capable of providing an `AllergyIntolerance.patient` with a valid reference to a US Core Patient Profile.[§](requirements.md#CONF-0109)
* US Core Requestors **SHALL** be capable of processing an `AllergyIntolerance.patient` with a valid reference to a US Core Patient Profile.[§](requirements.md#CONF-0110)

**Figure 9: US Core AllergyIntolerance.patient**
![](Must_Support_AllergyIntolerance.png)

When a Reference type element is labeled as **Must Support**, has multiple target profiles referenced, and specific targets are labeled as **Must Support**, the **Must Support** target profile(s) **SHALL** be supported.[§](requirements.md#CONF-0810) When a Reference type element labeled as **Additional USCDI**, has multiple target profiles referenced, and specific targets are labeled as **Must Support**, the **Must Support** target profile(s) **SHALL** be supported by Certifying Systems.[§](requirements.md#CONF-0811)

For example, the US Core DocumentReference Profile `DocumentReference.author` is a **Must Support** element, and six target profiles are displayed with only the US Core Practitioner Profile labeled **Must Support**. When claiming conformance to this profile:

* US Core Responders **SHALL** be capable of providing a DocumentReference.author with a valid reference to a US Core Practitioner Profile.[§](requirements.md#CONF-0105)
* US Core Requestors **SHALL** be capable of processing a DocumentReference.author with a valid reference to a US Core Practitioner Profile.[§](requirements.md#CONF-0106)

Systems can support other references, but this is not a requirement of US Core.[§](requirements.md#CONF-0107),[§](requirements.md#CONF-0108)

**Figure 10: US Core DocumentReference.author**
![](Must_Support_DocumentReference.png)

The tables below list the **Must Support** target US Core Profiles and FHIR Resources for each US Core Profile.

**Must Support** Targets for **Must Support** US Core Elements

| | |
| :--- | :--- |
| [US Core Pediatric Head Occipital Frontal Circumference Percentile Profile](StructureDefinition-head-occipital-frontal-circumference-percentile.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Pediatric BMI for Age Observation Profile](StructureDefinition-pediatric-bmi-for-age.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Pediatric Weight for Height Observation Profile](StructureDefinition-pediatric-weight-for-height.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core ADI DocumentReference Profile](StructureDefinition-us-core-adi-documentreference.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md) |
| [US Core AllergyIntolerance Profile](StructureDefinition-us-core-allergyintolerance.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Average Blood Pressure Profile](StructureDefinition-us-core-average-blood-pressure.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Blood Pressure Profile](StructureDefinition-us-core-blood-pressure.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core BMI Profile](StructureDefinition-us-core-bmi.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Body Height Profile](StructureDefinition-us-core-body-height.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Body Temperature Profile](StructureDefinition-us-core-body-temperature.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Body Weight Profile](StructureDefinition-us-core-body-weight.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Care Experience Preference Profile](StructureDefinition-us-core-care-experience-preference.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core CarePlan Profile](StructureDefinition-us-core-careplan.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core CareTeam Profile](StructureDefinition-us-core-careteam.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core PractitionerRole Profile](StructureDefinition-us-core-practitionerrole.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core Condition Encounter Diagnosis Profile](StructureDefinition-us-core-condition-encounter-diagnosis.md) | [US Core Encounter Profile](StructureDefinition-us-core-encounter.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Condition Problems and Health Concerns Profile](StructureDefinition-us-core-condition-problems-health-concerns.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Coverage Profile](StructureDefinition-us-core-coverage.md) | [US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Device Profile](StructureDefinition-us-core-device.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core DiagnosticReport Profile for Laboratory Results Reporting](StructureDefinition-us-core-diagnosticreport-lab.md) | [US Core Encounter Profile](StructureDefinition-us-core-encounter.md)[US Core Laboratory Result Observation Profile](StructureDefinition-us-core-observation-lab.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md) |
| [US Core DiagnosticReport Profile for Report and Note Exchange](StructureDefinition-us-core-diagnosticreport-note.md) | [US Core Encounter Profile](StructureDefinition-us-core-encounter.md)[US Core Observation Clinical Result Profile](StructureDefinition-us-core-observation-clinical-result.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md) |
| [US Core DocumentReference Profile](StructureDefinition-us-core-documentreference.md) | [US Core Encounter Profile](StructureDefinition-us-core-encounter.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md) |
| [US Core Encounter Profile](StructureDefinition-us-core-encounter.md) | [US Core Condition Encounter Diagnosis Profile](StructureDefinition-us-core-condition-encounter-diagnosis.md)[US Core Condition Problems and Health Concerns Profile](StructureDefinition-us-core-condition-problems-health-concerns.md)[US Core Location Profile](StructureDefinition-us-core-location.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md) |
| [US Core FamilyMemberHistory Profile](StructureDefinition-us-core-familymemberhistory.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Goal Profile](StructureDefinition-us-core-goal.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md) |
| [US Core Head Circumference Profile](StructureDefinition-us-core-head-circumference.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Heart Rate Profile](StructureDefinition-us-core-heart-rate.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Immunization Profile](StructureDefinition-us-core-immunization.md) | [US Core Encounter Profile](StructureDefinition-us-core-encounter.md)[US Core Location Profile](StructureDefinition-us-core-location.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md) |
| [US Core Location Profile](StructureDefinition-us-core-location.md) | [US Core Organization Profile](StructureDefinition-us-core-organization.md) |
| [US Core MedicationDispense Profile](StructureDefinition-us-core-medicationdispense.md) | [US Core Encounter Profile](StructureDefinition-us-core-encounter.md)[US Core Medication Profile](StructureDefinition-us-core-medication.md)[US Core MedicationRequest Profile](StructureDefinition-us-core-medicationrequest.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core MedicationRequest Profile](StructureDefinition-us-core-medicationrequest.md) | [US Core Encounter Profile](StructureDefinition-us-core-encounter.md)[US Core Medication Profile](StructureDefinition-us-core-medication.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md) |
| [US Core Observation ADI Documentation Profile](StructureDefinition-us-core-observation-adi-documentation.md) | [US Core ADI DocumentReference Profile](StructureDefinition-us-core-adi-documentreference.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md) |
| [US Core Observation Clinical Result Profile](StructureDefinition-us-core-observation-clinical-result.md) | [US Core Encounter Profile](StructureDefinition-us-core-encounter.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md) |
| [US Core Laboratory Result Observation Profile](StructureDefinition-us-core-observation-lab.md) | [US Core Encounter Profile](StructureDefinition-us-core-encounter.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core Specimen Profile](StructureDefinition-us-core-specimen.md) |
| [US Core Observation Occupation Profile](StructureDefinition-us-core-observation-occupation.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Observation Pregnancy Intent Profile](StructureDefinition-us-core-observation-pregnancyintent.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Observation Pregnancy Status Profile](StructureDefinition-us-core-observation-pregnancystatus.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Observation Screening Assessment Profile](StructureDefinition-us-core-observation-screening-assessment.md) | [US Core Observation Screening Assessment Profile](StructureDefinition-us-core-observation-screening-assessment.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core QuestionnaireResponse Profile](StructureDefinition-us-core-questionnaireresponse.md) |
| [US Core Observation Sexual Orientation Profile](StructureDefinition-us-core-observation-sexual-orientation.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core PractitionerRole Profile](StructureDefinition-us-core-practitionerrole.md) | [Endpoint](http://hl7.org/fhir/R4/endpoint.html)[US Core Location Profile](StructureDefinition-us-core-location.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md) |
| [US Core Procedure Profile](StructureDefinition-us-core-procedure.md) | [US Core Encounter Profile](StructureDefinition-us-core-encounter.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Provenance Profile](StructureDefinition-us-core-provenance.md) | [Resource][US Core Organization Profile](StructureDefinition-us-core-organization.md) |
| [US Core Pulse Oximetry Profile](StructureDefinition-us-core-pulse-oximetry.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core QuestionnaireResponse Profile](StructureDefinition-us-core-questionnaireresponse.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md) |
| [US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Respiratory Rate Profile](StructureDefinition-us-core-respiratory-rate.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core ServiceRequest Profile](StructureDefinition-us-core-servicerequest.md) | [US Core Encounter Profile](StructureDefinition-us-core-encounter.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md) |
| [US Core Simple Observation Profile](StructureDefinition-us-core-simple-observation.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md) |
| [US Core Smoking Status Observation Profile](StructureDefinition-us-core-smokingstatus.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md) |
| [US Core Specimen Profile](StructureDefinition-us-core-specimen.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Treatment Intervention Preference Profile](StructureDefinition-us-core-treatment-intervention-preference.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |
| [US Core Vital Signs Profile](StructureDefinition-us-core-vital-signs.md) | [US Core Patient Profile](StructureDefinition-us-core-patient.md) |

Additional **Must Support** Targets for Certifying Systems supporting **Additional USCDI** US Core Elements as **Must Support** (see [Additional USCDI Requirements](#additional-uscdi-requirements) above).

| | |
| :--- | :--- |
| [US Core CarePlan Profile](StructureDefinition-us-core-careplan.md) | [US Core Condition Problems and Health Concerns Profile](StructureDefinition-us-core-condition-problems-health-concerns.md) |
| [US Core Procedure Profile](StructureDefinition-us-core-procedure.md) | [US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md) |

##### Choice of At Least One Target for US Core Profiles

When a Reference element is labeled as **Must Support** has multiple target profiles referenced, but none are labeled as **Must Support**, **at least one** target profile **SHALL** be supported. When a Reference element is labeled as **Additional USCDI** has multiple target profiles referenced, but none are labeled as **Must Support**, **at least one** target profile **SHALL** be supported by Certifying Systems.[§](requirements.md#CONF-0883)

For example, the US Core Vital Signs Profile `Observation.performer` is a **Must Support** element, and there are six target profiles displayed with none labeled as **Must Support**. When claiming conformance to this profile:

* US Core Responders **SHALL** be capable of supporting `Observation.performer` with a valid reference to **at least one** target profile.[§](requirements.md#CONF-0881)
* US Core Requestors **SHALL** be capable of processing `Observation.performer` with a valid reference to **any** target profile.[§](requirements.md#CONF-0882)

**Figure 11: US Core Vital Signs Profile `Observation.performer`**
![](Must_Support_vital_signs.performer.png)

The tables below list the **at least one** candidate target US Core Profiles and FHIR Resources for each US Core Profile. Note that these targets may overlap with the **Must Support** Targets listed above.

Choice of Targets for **Must Support** US Core Elements

| | |
| :--- | :--- |
| [US Core Pediatric Head Occipital Frontal Circumference Percentile Profile](StructureDefinition-head-occipital-frontal-circumference-percentile.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core Pediatric BMI for Age Observation Profile](StructureDefinition-pediatric-bmi-for-age.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core Pediatric Weight for Height Observation Profile](StructureDefinition-pediatric-weight-for-height.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core Average Blood Pressure Profile](StructureDefinition-us-core-average-blood-pressure.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core Blood Pressure Profile](StructureDefinition-us-core-blood-pressure.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core BMI Profile](StructureDefinition-us-core-bmi.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core Body Height Profile](StructureDefinition-us-core-body-height.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core Body Temperature Profile](StructureDefinition-us-core-body-temperature.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core Body Weight Profile](StructureDefinition-us-core-body-weight.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core Head Circumference Profile](StructureDefinition-us-core-head-circumference.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core Heart Rate Profile](StructureDefinition-us-core-heart-rate.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core Pulse Oximetry Profile](StructureDefinition-us-core-pulse-oximetry.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core Respiratory Rate Profile](StructureDefinition-us-core-respiratory-rate.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core Vital Signs Profile](StructureDefinition-us-core-vital-signs.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |

Choice of Targets for **Additional USCDI** US Core Elements

| | |
| :--- | :--- |
| [US Core AllergyIntolerance Profile](StructureDefinition-us-core-allergyintolerance.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core Care Experience Preference Profile](StructureDefinition-us-core-care-experience-preference.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core CarePlan Profile](StructureDefinition-us-core-careplan.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Device Profile](StructureDefinition-us-core-device.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core Condition Encounter Diagnosis Profile](StructureDefinition-us-core-condition-encounter-diagnosis.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core Condition Problems and Health Concerns Profile](StructureDefinition-us-core-condition-problems-health-concerns.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core MedicationRequest Profile](StructureDefinition-us-core-medicationrequest.md) | [Condition](http://hl7.org/fhir/R4/condition.html)[Observation](http://hl7.org/fhir/R4/observation.html) |
| [US Core Observation Occupation Profile](StructureDefinition-us-core-observation-occupation.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core Observation Pregnancy Intent Profile](StructureDefinition-us-core-observation-pregnancyintent.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core Observation Pregnancy Status Profile](StructureDefinition-us-core-observation-pregnancystatus.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |
| [US Core Procedure Profile](StructureDefinition-us-core-procedure.md) | [Condition](http://hl7.org/fhir/R4/condition.html)[DiagnosticReport](http://hl7.org/fhir/R4/diagnosticreport.html)[DocumentReference](http://hl7.org/fhir/R4/documentreference.html)[Observation](http://hl7.org/fhir/R4/observation.html)[Procedure](http://hl7.org/fhir/R4/procedure.html)[US Core CarePlan Profile](StructureDefinition-us-core-careplan.md)[US Core ServiceRequest Profile](StructureDefinition-us-core-servicerequest.md) |
| [US Core ServiceRequest Profile](StructureDefinition-us-core-servicerequest.md) | [Condition](http://hl7.org/fhir/R4/condition.html)[DiagnosticReport](http://hl7.org/fhir/R4/diagnosticreport.html)[DocumentReference](http://hl7.org/fhir/R4/documentreference.html)[Observation](http://hl7.org/fhir/R4/observation.html) |
| [US Core Simple Observation Profile](StructureDefinition-us-core-simple-observation.md) | [ImagingStudy](http://hl7.org/fhir/R4/imagingstudy.html)[Media](http://hl7.org/fhir/R4/media.html)[MolecularSequence](http://hl7.org/fhir/R4/molecularsequence.html)[Observation](http://hl7.org/fhir/R4/observation.html)[US Core DocumentReference Profile](StructureDefinition-us-core-documentreference.md)[US Core QuestionnaireResponse Profile](StructureDefinition-us-core-questionnaireresponse.md) |
| [US Core Treatment Intervention Preference Profile](StructureDefinition-us-core-treatment-intervention-preference.md) | [PractitionerRole](http://hl7.org/fhir/R4/practitionerrole.html)[US Core CareTeam Profile](StructureDefinition-us-core-careteam.md)[US Core Organization Profile](StructureDefinition-us-core-organization.md)[US Core Patient Profile](StructureDefinition-us-core-patient.md)[US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md)[US Core RelatedPerson Profile](StructureDefinition-us-core-relatedperson.md) |

#### Must Support - Choice of Data Types

If a **Must Support** element has a choice of datatypes for its content, the datatypes the Server **SHALL** support are labeled as **Must Support**. If an **Additional USCDI** element has a choice of datatypes for its content, the datatypes the Certifying System **SHALL** support are labeled as **Must Support**.[§](requirements.md#CONF-0884)

For example, the [US Core Observation Clinical Result Profile](StructureDefinition-us-core-observation-clinical-result.md) effectiveDateTime is labeled **Must Support**. When claiming conformance to this profile:

* US Core Responders **SHALL** be capable of populating `Observation.effectiveDateTime`.[§](requirements.md#CONF-0111)
* US Core Requestors **SHALL** be capable of processing `Observation.effectiveDateTime`.[§](requirements.md#CONF-0112)

Systems **MAY** support populating and processing other choice elements (such as Observation.effectivePeriod), but this is not a requirement of US Core.[§](requirements.md#CONF-0113),[§](requirements.md#CONF-0114)

**Figure : US Core Observation.effectiveDateTime**
![](Must_Support_Observation.effective.png)

For the [US Core Observation Clinical Result Profile](StructureDefinition-us-core-observation-clinical-result.md) value element, multiple elements are labeled **Must Support**. When claiming conformance to this profile:

* US Core Responders **SHALL** be capable of populating `Observation.valueQuantity`, `Observation.valueCodeableConcept`, and `Observation.valueString`.[§](requirements.md#CONF-0111)
* US Core Requestors **SHALL** be capable of processing `Observation.valueQuantity`, `Observation.valueCodeableConcept`, and `Observation.valueString`.[§](requirements.md#CONF-0112)

Systems can support the other elements, but this is not a requirement of US Core.[§](requirements.md#CONF-0113),[§](requirements.md#CONF-0114)

**Figure 12: US Core `Observation.value[x]`**
![](Must_Support_Observation.value.png)

#### Must Support - Choice of Profile Elements

There are several instances in this Guide where there is a choice of supporting one or another profile element to meet the **Must Support** or **Additional USCDI** requirements. In such cases, the Server or Certifying System **SHALL** support at least one element,[§](requirements.md#CONF-0115) and the Client application **SHALL** support all elements.[§](requirements.md#CONF-0116) Unfortunately, there is no way to define this in a computable way, but these instances are documented in the **Profile specific implementation guidance** sections.

For example:

* [US Core MedicationRequest Profile](StructureDefinition-us-core-medicationrequest.md) can represent that information is from a secondary source using a boolean flag in `MedicationRequest.reportedBoolean` or a reference using `MedicationRequest.reportedReference`. 
* Although both are marked as **Must Support**, the Server system is not required to support both, but **SHALL** support at least one of these elements.
* The Client application **SHALL** support both elements.
 

**Figure 13: US Core `MedicationRequest.reported[x]`**
![](Must_Support_MedicationRequest.reported.png)

#### Must Support - Slices

FHIR profiles use [slicing](http://hl7.org/fhir/R4/profiling.html#slicing) to define repeating elements (elements that may occur more than once in an instance) by putting constraints on one or more of the repeating elements ("slices"). See Figure 14 below for how that is represented in the guide.

The element that defines the slicing discriminator ("slicer") may define constraints that apply across all slices for the following element properties: max, type (code, profile, targetProfile, aggregation, and versioning), fixed[x], pattern[x], minValue[x], maxValue[x], maxLength, constraints, required and extensible bindings (including additional bindings), mustHaveValue, and valueAlternatives. However, the slicer's Must Support property **only** defines the element level **Must Support/Additional USCDI** property. In other words, the slicer's **Must Support/Additional USCDI** is not inherited by the slices, and each slice must be explicitly tagged with the **Must Support/Additional USCDI** property to define that slice's conformance strength.[§](requirements.md#CONF-0814),[§](requirements.md#CONF-0872) If no **Must Support/Additional USCDI** property is defined for the slice, then support for that slice's definition is optional.[§](requirements.md#CONF-0813),[§](requirements.md#CONF-0871)

For example, the [US Core Organization Profile](StructureDefinition-us-core-organization.md) `Organization.identifier` element is a Must Support slicer element and defines three slices, "NPI", "CLIA", and "NAIC". Only the "NPI" slice is labeled as a Must Support element. When claiming conformance to this profile:

* US Core Responders **SHALL** be capable of providing an `Organization.identifier` that conforms to the slicer constraints and the "NPI" slice's constraints. (note that in this case, these conformance requirements are the same - by conforming to the "NPI" slice's constraints, the slicer constraints are met as well).
* US Core Requestors **SHALL** be capable of processing an `Organization.identifier` that conforms to slicer constraints and the "NPI" slice's constraints.
* Systems **MAY** support the "CLIA" and "NAIC" slices, but this is not a requirement for US Core. 

**Figure 14: US Core Organization.identifier**
![](Must_Support_Organization_identifier.png)

Note that if a slice is labeled as **Must Support/Additional USCDI** and the slicer element is not labeled as **Must Support/Additional USCDI**, then if the server/certifying system supports the element, it must support the slice's definition. There are no examples of this structure in US Core.[§](requirements.md#CONF-0812)

