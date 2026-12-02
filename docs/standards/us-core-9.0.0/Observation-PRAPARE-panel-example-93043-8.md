# PRAPARE Panel Example 93043-8 - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **PRAPARE Panel Example 93043-8**

## Example Observation: PRAPARE Panel Example 93043-8

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Profile: [US Core Observation Screening Assessment Profile](StructureDefinition-us-core-observation-screening-assessment.md) version: 9.0.0

**status**: Final

**category**: SDOH, Survey

**code**: Personal characteristics

**subject**: [Amy V. Baxter (no stated gender), DoB: 1987-02-20 ( Medical Record Number: 1032702 (use: usual, ))](Patient-example.md)

**effective**: 2022-03-28 18:30:40-0700

**performer**: [Amy V. Baxter (no stated gender), DoB: 1987-02-20 ( Medical Record Number: 1032702 (use: usual, ))](Patient-example.md)

**hasMember**: 

* [Observation Hispanic or Latino](Observation-PRAPARE-item-example-56051-6.md)
* [Observation Race](Observation-PRAPARE-multiselect-item-example-32624-9-answer0.md)
* [Observation Race](Observation-PRAPARE-multiselect-item-example-32624-9-answer1.md)
* [Observation Has season or migrant farm work been your or your family's main source of income at any point in past 2 years [PRAPARE]](Observation-PRAPARE-item-example-93035-4.md)
* [Observation Discharged from the U.S. Armed Forces](Observation-PRAPARE-item-example-93034-7.md)
* [Observation Preferred language](Observation-PRAPARE-item-example-54899-0.md)

**derivedFrom**: [Response to Questionnaire '->Protocol for Responding to and Assessing Patients' Assets, Risks, and Experiences [PRAPARE]' about '->Amy V. Shaw'](QuestionnaireResponse-prapare-example.md)



## Resource Content

```json
{
  "resourceType" : "Observation",
  "id" : "PRAPARE-panel-example-93043-8",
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
      "code" : "93043-8",
      "display" : "Personal characteristics [PRAPARE]"
    }],
    "text" : "Personal characteristics"
  },
  "subject" : {
    "reference" : "Patient/example"
  },
  "effectiveDateTime" : "2022-03-28T18:30:40-07:00",
  "performer" : [{
    "reference" : "Patient/example"
  }],
  "hasMember" : [{
    "reference" : "Observation/PRAPARE-item-example-56051-6"
  },
  {
    "reference" : "Observation/PRAPARE-multiselect-item-example-32624-9-answer0"
  },
  {
    "reference" : "Observation/PRAPARE-multiselect-item-example-32624-9-answer1"
  },
  {
    "reference" : "Observation/PRAPARE-item-example-93035-4"
  },
  {
    "reference" : "Observation/PRAPARE-item-example-93034-7"
  },
  {
    "reference" : "Observation/PRAPARE-item-example-54899-0"
  }],
  "derivedFrom" : [{
    "reference" : "QuestionnaireResponse/prapare-example"
  }]
}

```
