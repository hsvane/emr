# Taps Item Example 88037-7 - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **Taps Item Example 88037-7**

## Example Observation: Taps Item Example 88037-7

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Profile: [US Core Observation Screening Assessment Profile](StructureDefinition-us-core-observation-screening-assessment.md) version: 9.0.0

**status**: Final

**category**: Survey

**code**: How often have you had five or more drinks in one day during the past year [Reported]

**subject**: [Amy V. Baxter (no stated gender), DoB: 1987-02-20 ( Medical Record Number: 1032702 (use: usual, ))](Patient-example.md)

**effective**: 2023-08-14 20:40:49+0000

**performer**: [Practitioner Ronald Bone ](Practitioner-practitioner-1.md)

**value**: Never

**note**: 

> 

Some measures (like electronic Clinical Quality Measure (eCQM) used by CMS) define "risky drinker" differently based on sex: 4 or more drinks per day for women and 5 or more drinks per day for men. The LOINC for 4 or more drinks per day is [LOINC: 75889-6].


**derivedFrom**: [Tobacco, Alcohol, Prescription medications, and other Substance use screen [TAPS] QuestionnaireResponse Example](QuestionnaireResponse-TAPS.md)



## Resource Content

```json
{
  "resourceType" : "Observation",
  "id" : "TAPS-item-example-88037-7",
  "meta" : {
    "profile" : ["http://hl7.org/fhir/us/core/StructureDefinition/us-core-observation-screening-assessment|9.0.0"]
  },
  "status" : "final",
  "category" : [{
    "coding" : [{
      "system" : "http://terminology.hl7.org/CodeSystem/observation-category",
      "code" : "survey",
      "display" : "Survey"
    }]
  }],
  "code" : {
    "coding" : [{
      "system" : "http://loinc.org",
      "code" : "88037-7",
      "display" : "How often have you had five or more drinks in one day during the past year [Reported]"
    }],
    "text" : "How often have you had five or more drinks in one day during the past year [Reported]"
  },
  "subject" : {
    "reference" : "Patient/example"
  },
  "effectiveDateTime" : "2023-08-14T20:40:49.675000+00:00",
  "performer" : [{
    "reference" : "Practitioner/practitioner-1"
  }],
  "valueCodeableConcept" : {
    "coding" : [{
      "system" : "http://loinc.org",
      "code" : "LA6270-8",
      "display" : "Never"
    }],
    "text" : "Never"
  },
  "note" : [{
    "text" : "Some measures (like electronic Clinical Quality Measure (eCQM) used by CMS) define \"risky drinker\" differently based on sex: 4 or more drinks per day for women and 5 or more drinks per day for men. The LOINC for 4 or more drinks per day is [LOINC: 75889-6]."
  }],
  "derivedFrom" : [{
    "reference" : "QuestionnaireResponse/TAPS",
    "display" : "Tobacco, Alcohol, Prescription medications, and other Substance use screen [TAPS] QuestionnaireResponse Example"
  }]
}

```
