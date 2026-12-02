# 10 minute Apgar Reflex Irritability Example - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **10 minute Apgar Reflex Irritability Example**

## Example Observation: 10 minute Apgar Reflex Irritability Example

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Profile: [US Core Observation Screening Assessment Profile](StructureDefinition-us-core-observation-screening-assessment.md) version: 9.0.0

**status**: Final

**category**: Survey

**code**: Apgar response to stimulus score

**subject**: [Infant Example (no stated gender), DoB: 2020-06-02 ( Medical Record Number: 1032703 (use: usual, ))](Patient-infant-example.md)

**effective**: 2016-05-18

**performer**: [Ronald Bone](Practitioner-practitioner-1.md)

**value**: 2. Grimace and pulling away, cough, or sneeze during suctioning



## Resource Content

```json
{
  "resourceType" : "Observation",
  "id" : "10-minute-apgar-reflex-irritability",
  "meta" : {
    "profile" : ["http://hl7.org/fhir/us/core/StructureDefinition/us-core-observation-screening-assessment|9.0.0"]
  },
  "status" : "final",
  "category" : [{
    "coding" : [{
      "system" : "http://terminology.hl7.org/CodeSystem/observation-category",
      "code" : "survey",
      "display" : "Survey"
    }],
    "text" : "Survey"
  }],
  "code" : {
    "coding" : [{
      "system" : "http://loinc.org",
      "code" : "32404-6",
      "display" : "10 minute Apgar Reflex Irritability"
    }],
    "text" : "Apgar response to stimulus score"
  },
  "subject" : {
    "reference" : "Patient/infant-example"
  },
  "effectiveDateTime" : "2016-05-18",
  "performer" : [{
    "reference" : "Practitioner/practitioner-1",
    "display" : "Ronald Bone"
  }],
  "valueCodeableConcept" : {
    "coding" : [{
      "extension" : [{
        "url" : "http://hl7.org/fhir/StructureDefinition/ordinalValue",
        "valueDecimal" : 2
      }],
      "system" : "http://loinc.org",
      "code" : "LA6721-0",
      "display" : "Grimace and pulling away, cough, or sneeze during suctioning"
    }],
    "text" : "2. Grimace and pulling away, cough, or sneeze during suctioning"
  }
}

```
