# PHQ9 Item Example 44260-8 - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **PHQ9 Item Example 44260-8**

## Example Observation: PHQ9 Item Example 44260-8

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Profile: [US Core Observation Screening Assessment Profile](StructureDefinition-us-core-observation-screening-assessment.md) version: 9.0.0

**status**: Final

**category**: Survey, Disability Status

**code**: Thoughts that you would be better off dead, or of hurting yourself in some way in last 2 weeks [Reported.PHQ]

**subject**: [Amy V. Baxter (no stated gender), DoB: 1987-02-20 ( Medical Record Number: 1032702 (use: usual, ))](Patient-example.md)

**effective**: 2022-11-29 20:50:32+0000

**performer**: [Practitioner Ronald Bone ](Practitioner-practitioner-1.md)

**value**: Not at all

**derivedFrom**: [Response to Questionnaire '->PHQ-9 Example' about '->Amy V. Baxter (no stated gender), DoB: 1987-02-20 ( Medical Record Number: 1032702 (use: usual, ))'](QuestionnaireResponse-phq-9-example.md)



## Resource Content

```json
{
  "resourceType" : "Observation",
  "id" : "PHQ9-item-example-44260-8",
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
  },
  {
    "coding" : [{
      "system" : "http://hl7.org/fhir/us/core/CodeSystem/us-core-category",
      "code" : "disability-status",
      "display" : "Disability Status"
    }]
  }],
  "code" : {
    "coding" : [{
      "system" : "http://loinc.org",
      "code" : "44260-8",
      "display" : "Thoughts that you would be better off dead, or of hurting yourself in some way in last 2 weeks [Reported.PHQ]"
    }],
    "text" : "Thoughts that you would be better off dead, or of hurting yourself in some way in last 2 weeks [Reported.PHQ]"
  },
  "subject" : {
    "reference" : "Patient/example"
  },
  "effectiveDateTime" : "2022-11-29T20:50:32.718000+00:00",
  "performer" : [{
    "reference" : "Practitioner/practitioner-1"
  }],
  "valueCodeableConcept" : {
    "coding" : [{
      "system" : "http://loinc.org",
      "code" : "LA6568-5",
      "display" : "Not at all"
    }],
    "text" : "Not at all"
  },
  "derivedFrom" : [{
    "reference" : "QuestionnaireResponse/phq-9-example"
  }]
}

```
