# Occupation Observation Example - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **Occupation Observation Example**

## Example Observation: Occupation Observation Example

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Profile: [US Core Observation Occupation Profile](StructureDefinition-us-core-observation-occupation.md) version: 9.0.0

**status**: Final

**category**: Social History

**code**: History of Occupation

**subject**: [Amy V. Baxter (no stated gender), DoB: 1987-02-20 ( Medical Record Number: 1032702 (use: usual, ))](Patient-example.md)

**effective**: 2015-04-24 --> (ongoing)

**performer**: [Dr Ronald Bone](Practitioner-practitioner-1.md)

**value**: Certified Nursing Assistant (CNA) [Nursing Assistants]

### Components

| | | |
| :--- | :--- | :--- |
| - | **Code** | **Value[x]** |
| * | History of Occupation Industry | Home nursing services |



## Resource Content

```json
{
  "resourceType" : "Observation",
  "id" : "observation-occupation",
  "meta" : {
    "profile" : ["http://hl7.org/fhir/us/core/StructureDefinition/us-core-observation-occupation|9.0.0"]
  },
  "status" : "final",
  "category" : [{
    "coding" : [{
      "system" : "http://terminology.hl7.org/CodeSystem/observation-category",
      "code" : "social-history"
    }]
  }],
  "code" : {
    "coding" : [{
      "system" : "http://loinc.org",
      "code" : "11341-5",
      "display" : "History of Occupation"
    }]
  },
  "subject" : {
    "reference" : "Patient/example"
  },
  "effectivePeriod" : {
    "start" : "2015-04-24"
  },
  "performer" : [{
    "reference" : "Practitioner/practitioner-1",
    "display" : "Dr Ronald Bone"
  }],
  "valueCodeableConcept" : {
    "coding" : [{
      "system" : "http://terminology.hl7.org/CodeSystem/PHOccupationalDataForHealthODH",
      "code" : "31-1014.00.007136",
      "display" : "Certified Nursing Assistant (CNA) [Nursing Assistants]"
    }]
  },
  "component" : [{
    "code" : {
      "coding" : [{
        "system" : "http://loinc.org",
        "code" : "86188-0",
        "display" : "History of Occupation Industry"
      }]
    },
    "valueCodeableConcept" : {
      "coding" : [{
        "system" : "http://terminology.hl7.org/CodeSystem/PHOccupationalDataForHealthODH",
        "code" : "621610.008495",
        "display" : "Home nursing services"
      }]
    }
  }]
}

```
