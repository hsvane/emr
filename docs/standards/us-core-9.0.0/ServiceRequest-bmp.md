# ServiceRequest BMP Example - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **ServiceRequest BMP Example**

## Example ServiceRequest: ServiceRequest BMP Example

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Profile: [US Core ServiceRequest Profile](StructureDefinition-us-core-servicerequest.md) version: 9.0.0

**status**: Active

**intent**: Order

**category**: Laboratory Order

**code**: Basic Metabolic Panel (BMP)

**subject**: [Amy Shaw](Patient-example.md)

**encounter**: [Office Visit](Encounter-example-1.md)

**authoredOn**: 2024-10-13 10:59:38-0800

**requester**: [Practitioner Ronald Bone ](Practitioner-practitioner-1.md)

**reasonCode**: General adult medical examination



## Resource Content

```json
{
  "resourceType" : "ServiceRequest",
  "id" : "bmp",
  "meta" : {
    "profile" : ["http://hl7.org/fhir/us/core/StructureDefinition/us-core-servicerequest|9.0.0"]
  },
  "status" : "active",
  "intent" : "order",
  "category" : [{
    "coding" : [{
      "system" : "http://snomed.info/sct",
      "version" : "http://snomed.info/sct/731000124108",
      "code" : "108252007",
      "display" : "Laboratory procedure (procedure)"
    }],
    "text" : "Laboratory Order"
  }],
  "code" : {
    "coding" : [{
      "system" : "http://loinc.org",
      "code" : "24321-2",
      "display" : "Basic metabolic 2000 panel - Serum or Plasma"
    }],
    "text" : "Basic Metabolic Panel (BMP)"
  },
  "subject" : {
    "reference" : "Patient/example",
    "display" : "Amy Shaw"
  },
  "encounter" : {
    "reference" : "Encounter/example-1",
    "display" : "Office Visit"
  },
  "authoredOn" : "2024-10-13T10:59:38-08:00",
  "requester" : {
    "reference" : "Practitioner/practitioner-1"
  },
  "reasonCode" : [{
    "coding" : [{
      "system" : "http://hl7.org/fhir/sid/icd-10-cm",
      "code" : "Z00.00",
      "display" : "Encounter for general adult medical examination without abnormal findings"
    }],
    "text" : "General adult medical examination"
  }]
}

```
