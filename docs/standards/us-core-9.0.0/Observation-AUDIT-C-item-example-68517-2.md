# Audit-C Item Example 68517-2 - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **Audit-C Item Example 68517-2**

## Example Observation: Audit-C Item Example 68517-2

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Profile: [US Core Observation Screening Assessment Profile](StructureDefinition-us-core-observation-screening-assessment.md) version: 9.0.0

**status**: Final

**category**: Survey

**code**: How many times in the past year have you have X or more drinks in a day?

**subject**: [Amy V. Baxter (no stated gender), DoB: 1987-02-20 ( Medical Record Number: 1032702 (use: usual, ))](Patient-example.md)

**effective**: 2023-08-14 20:40:49+0000

**performer**: [Practitioner Ronald Bone ](Practitioner-practitioner-1.md)

**value**: 0 # per year (Details: UCUM code/a = '/a')

**note**: 

> 

Where X is 5 for men and 4 for women, and a response of greater than, or equal to, 1 is positive.


**derivedFrom**: [Alcohol Use Disorder Identification Test - Consumption [AUDIT-C] QuestionnaireResponse Example](QuestionnaireResponse-AUDIT-C.md)



## Resource Content

```json
{
  "resourceType" : "Observation",
  "id" : "AUDIT-C-item-example-68517-2",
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
      "code" : "68517-2",
      "display" : "How many times in the past year have you have X or more drinks in a day"
    }],
    "text" : "How many times in the past year have you have X or more drinks in a day?"
  },
  "subject" : {
    "reference" : "Patient/example"
  },
  "effectiveDateTime" : "2023-08-14T20:40:49.675000+00:00",
  "performer" : [{
    "reference" : "Practitioner/practitioner-1"
  }],
  "valueQuantity" : {
    "value" : 0,
    "unit" : "# per year",
    "system" : "http://unitsofmeasure.org",
    "code" : "/a"
  },
  "note" : [{
    "text" : "Where X is 5 for men and 4 for women, and a response of  greater than, or equal to, 1 is positive."
  }],
  "derivedFrom" : [{
    "reference" : "QuestionnaireResponse/AUDIT-C",
    "display" : "Alcohol Use Disorder Identification Test - Consumption [AUDIT-C] QuestionnaireResponse Example"
  }]
}

```
