# Prapare Panel Example 93042-0 - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **Prapare Panel Example 93042-0**

## Example Observation: Prapare Panel Example 93042-0

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Profile: [US Core Observation Screening Assessment Profile](StructureDefinition-us-core-observation-screening-assessment.md) version: 9.0.0

**status**: Final

**category**: SDOH, Survey

**code**: Family and home

**subject**: [Amy V. Baxter (no stated gender), DoB: 1987-02-20 ( Medical Record Number: 1032702 (use: usual, ))](Patient-example.md)

**effective**: 2022-03-28 18:30:40-0700

**performer**: [Amy V. Baxter (no stated gender), DoB: 1987-02-20 ( Medical Record Number: 1032702 (use: usual, ))](Patient-example.md)

**hasMember**: 

* [Observation How many people are living or staying at this address [#]](Observation-PRAPARE-item-example-63512-8.md)
* [Observation Housing status](Observation-PRAPARE-item-example-71802-3.md)
* [Observation Are you worried about losing your housing [PRAPARE]](Observation-PRAPARE-item-example-93033-9.md)
* [Observation Address](Observation-PRAPARE-item-example-56799-0.md)

**derivedFrom**: [Response to Questionnaire '->Protocol for Responding to and Assessing Patients' Assets, Risks, and Experiences [PRAPARE]' about '->Amy V. Shaw'](QuestionnaireResponse-prapare-example.md)



## Resource Content

```json
{
  "resourceType" : "Observation",
  "id" : "PRAPARE-panel-example-93042-0",
  "meta" : {
    "profile" : ["http://hl7.org/fhir/us/core/StructureDefinition/us-core-observation-screening-assessment|9.0.0"]
  },
  "status" : "final",
  "category" : [{
    "coding" : [{
      "system" : "http://hl7.org/fhir/us/core/CodeSystem/us-core-category",
      "code" : "sdoh",
      "display" : "SDOH"
    }]
  },
  {
    "coding" : [{
      "system" : "http://terminology.hl7.org/CodeSystem/observation-category",
      "code" : "survey",
      "display" : "Survey"
    }]
  }],
  "code" : {
    "coding" : [{
      "system" : "http://loinc.org",
      "code" : "93042-0",
      "display" : "Family and home [PRAPARE]"
    }],
    "text" : "Family and home"
  },
  "subject" : {
    "reference" : "Patient/example"
  },
  "effectiveDateTime" : "2022-03-28T18:30:40-07:00",
  "performer" : [{
    "reference" : "Patient/example"
  }],
  "hasMember" : [{
    "reference" : "Observation/PRAPARE-item-example-63512-8"
  },
  {
    "reference" : "Observation/PRAPARE-item-example-71802-3"
  },
  {
    "reference" : "Observation/PRAPARE-item-example-93033-9"
  },
  {
    "reference" : "Observation/PRAPARE-item-example-56799-0"
  }],
  "derivedFrom" : [{
    "reference" : "QuestionnaireResponse/prapare-example"
  }]
}

```
