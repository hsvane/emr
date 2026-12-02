# US Core Clinical Result Observation Category - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **US Core Clinical Result Observation Category**

## ValueSet: US Core Clinical Result Observation Category 

| | | |
| :--- | :--- | :--- |
| *Official URL*:http://hl7.org/fhir/us/core/ValueSet/us-core-clinical-result-observation-category | *Version*:9.0.0 | |
| * Standards status: *[Trial-use](http://hl7.org/fhir/R4/versions.html#std-process) | [Maturity Level](changes-between-versions.md#us-core-maturity-levels): 3 | *Computable Name*:USCoreClinicalResultObservationCategory |
| *Other Identifiers:*OID:2.16.840.1.113883.4.642.40.2.48.2 | | |
| **Copyright/Legal**: Used by permission of HL7 International, all rights reserved Creative Commons License | | |

 
Used to classify the context of clinical result observations. 

 **References** 

* [US Core Observation Clinical Result Profile](StructureDefinition-us-core-observation-clinical-result.md)

**Changes since version 8.0.1:**

* No changes

### Logical Definition (CLD)

 

### Expansion

-------

 Explanation of the columns that may appear on this page: 

| | |
| :--- | :--- |
| Level | A few code lists that FHIR defines are hierarchical - each code is assigned a level. In this scheme, some codes are under other codes, and imply that the code they are under also applies |
| System | The source of the definition of the code (when the value set draws in codes defined elsewhere) |
| Code | The code (used as the code in the resource instance) |
| Display | The display (used in the*display*element of a[Coding](http://hl7.org/fhir/R4/datatypes.html#Coding)). If there is no display, implementers should not simply display the code, but map the concept into their application |
| Definition | An explanation of the meaning of the concept |
| Comments | Additional notes about how to use the code |



## Resource Content

```json
{
  "resourceType" : "ValueSet",
  "id" : "us-core-clinical-result-observation-category",
  "extension" : [{
    "url" : "http://hl7.org/fhir/StructureDefinition/structuredefinition-fmm",
    "valueInteger" : 3
  },
  {
    "url" : "http://hl7.org/fhir/StructureDefinition/structuredefinition-wg",
    "valueCode" : "cgp"
  },
  {
    "url" : "http://hl7.org/fhir/StructureDefinition/structuredefinition-standards-status",
    "valueCode" : "trial-use",
    "_valueCode" : {
      "extension" : [{
        "url" : "http://hl7.org/fhir/StructureDefinition/structuredefinition-conformance-derivedFrom",
        "valueCanonical" : "http://hl7.org/fhir/us/core/ImplementationGuide/hl7.fhir.us.core"
      }]
    }
  }],
  "url" : "http://hl7.org/fhir/us/core/ValueSet/us-core-clinical-result-observation-category",
  "identifier" : [{
    "system" : "urn:ietf:rfc:3986",
    "value" : "urn:oid:2.16.840.1.113883.4.642.40.2.48.2"
  }],
  "version" : "9.0.0",
  "name" : "USCoreClinicalResultObservationCategory",
  "title" : "US Core Clinical Result Observation Category",
  "status" : "active",
  "experimental" : false,
  "date" : "2023-04-13",
  "publisher" : "HL7 International / Cross-Group Projects",
  "contact" : [{
    "name" : "HL7 International / Cross-Group Projects",
    "telecom" : [{
      "system" : "url",
      "value" : "http://www.hl7.org/Special/committees/cgp"
    },
    {
      "system" : "email",
      "value" : "cgp@lists.HL7.org"
    }]
  }],
  "description" : "Used to classify the context of clinical result observations.",
  "jurisdiction" : [{
    "coding" : [{
      "system" : "urn:iso:std:iso:3166",
      "code" : "US"
    }]
  }],
  "copyright" : "Used by permission of HL7 International, all rights reserved Creative Commons License",
  "compose" : {
    "include" : [{
      "system" : "http://terminology.hl7.org/CodeSystem/observation-category",
      "concept" : [{
        "code" : "laboratory",
        "display" : "Laboratory"
      },
      {
        "code" : "exam",
        "display" : "Exam"
      },
      {
        "code" : "therapy",
        "display" : "Therapy"
      },
      {
        "code" : "imaging",
        "display" : "Imaging"
      },
      {
        "code" : "procedure",
        "display" : "Procedure"
      },
      {
        "code" : "vital-signs",
        "display" : "Vital Signs"
      },
      {
        "code" : "activity",
        "display" : "Activity"
      }]
    }]
  }
}

```
