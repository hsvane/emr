# Condition Duodenal Resolved Ulcer Example - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **Condition Duodenal Resolved Ulcer Example**

## Example Condition: Condition Duodenal Resolved Ulcer Example

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Last updated: 2016-08-10 07:15:07-0800

Profile: [US Core Condition Problems and Health Concerns Profile](StructureDefinition-us-core-condition-problems-health-concerns.md) version: 9.0.0

**Condition Asserted Date**: 2016-08-10

**clinicalStatus**: Resolved

**verificationStatus**: Confirmed

**category**: Problem List Item

**code**: Active Duodenal Ulcer

**subject**: [Amy V. Shaw](Patient-example.md)

**onset**: 2016-08-10

**abatement**: 2016-08-17

**recordedDate**: 2016-08-17 07:15:07-0800

**recorder**: [Dr Ronald Bone](Practitioner-practitioner-1.md)



## Resource Content

```json
{
  "resourceType" : "Condition",
  "id" : "condition-duodenal-ulcer-res",
  "meta" : {
    "lastUpdated" : "2016-08-10T07:15:07-08:00",
    "profile" : ["http://hl7.org/fhir/us/core/StructureDefinition/us-core-condition-problems-health-concerns|9.0.0"]
  },
  "extension" : [{
    "url" : "http://hl7.org/fhir/StructureDefinition/condition-assertedDate",
    "valueDateTime" : "2016-08-10"
  }],
  "clinicalStatus" : {
    "coding" : [{
      "system" : "http://terminology.hl7.org/CodeSystem/condition-clinical",
      "code" : "resolved",
      "display" : "Resolved"
    }],
    "text" : "Resolved"
  },
  "verificationStatus" : {
    "coding" : [{
      "system" : "http://terminology.hl7.org/CodeSystem/condition-ver-status",
      "code" : "confirmed",
      "display" : "Confirmed"
    }],
    "text" : "Confirmed"
  },
  "category" : [{
    "coding" : [{
      "system" : "http://terminology.hl7.org/CodeSystem/condition-category",
      "code" : "problem-list-item",
      "display" : "Problem List Item"
    }],
    "text" : "Problem List Item"
  }],
  "code" : {
    "coding" : [{
      "system" : "http://snomed.info/sct",
      "version" : "http://snomed.info/sct/731000124108",
      "code" : "51868009",
      "display" : "Ulcer of duodenum (disorder)"
    }],
    "text" : "Active Duodenal Ulcer"
  },
  "subject" : {
    "reference" : "Patient/example",
    "display" : "Amy V. Shaw"
  },
  "onsetDateTime" : "2016-08-10",
  "abatementDateTime" : "2016-08-17",
  "recordedDate" : "2016-08-17T07:15:07-08:00",
  "recorder" : {
    "reference" : "Practitioner/practitioner-1",
    "display" : "Dr Ronald Bone"
  }
}

```
