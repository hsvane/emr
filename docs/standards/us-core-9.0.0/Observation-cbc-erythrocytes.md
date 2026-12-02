# Erythrocytes Example - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **Erythrocytes Example**

## Example Observation: Erythrocytes Example

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

*This example may lack required data for laboratory results transmitted by a laboratory certified to perform testing on human specimens under the [Clinical Laboratory Improvement Amendments (CLIA)](http://www.cdc.gov/clia/).

Last updated: 2005-07-05 15:29:58+0000

Profile: [US Core Laboratory Result Observation Profile](StructureDefinition-us-core-observation-lab.md) version: 9.0.0

**status**: Final

**category**: Laboratory

**code**: Red Blood Cell (RBC) Count, Blood

**subject**: [Amy Shaw](Patient-example.md)

**effective**: 2005-07-05

**performer**: [Dr Ronald Bone](Practitioner-practitioner-1.md)

**value**: 4.58 10*6/uL (Details: UCUM code10*6/uL = '10*6/uL')

**interpretation**: Normal

**specimen**: [Whole Blood Specimen Example](Specimen-specimen-example-whole-blood.md)

### ReferenceRanges

| | | | |
| :--- | :--- | :--- | :--- |
| - | **Low** | **High** | **Type** |
| * | 4.1 10*6/uL (Details: UCUM code10*6/uL = '10*6/uL') | 6.1 10*6/uL (Details: UCUM code10*6/uL = '10*6/uL') | Normal Range |



## Resource Content

```json
{
  "resourceType" : "Observation",
  "id" : "cbc-erythrocytes",
  "meta" : {
    "lastUpdated" : "2005-07-05T15:29:58.597000+00:00",
    "profile" : ["http://hl7.org/fhir/us/core/StructureDefinition/us-core-observation-lab|9.0.0"]
  },
  "status" : "final",
  "category" : [{
    "coding" : [{
      "system" : "http://terminology.hl7.org/CodeSystem/observation-category",
      "code" : "laboratory",
      "display" : "Laboratory"
    }],
    "text" : "Laboratory"
  }],
  "code" : {
    "coding" : [{
      "system" : "http://loinc.org",
      "code" : "789-8",
      "display" : "Erythrocytes [#/volume] in Blood by Automated count"
    }],
    "text" : "Red Blood Cell (RBC) Count, Blood"
  },
  "subject" : {
    "reference" : "Patient/example",
    "display" : "Amy Shaw"
  },
  "effectiveDateTime" : "2005-07-05",
  "performer" : [{
    "reference" : "Practitioner/practitioner-1",
    "display" : "Dr Ronald Bone"
  }],
  "valueQuantity" : {
    "value" : 4.58,
    "unit" : "10*6/uL",
    "system" : "http://unitsofmeasure.org",
    "code" : "10*6/uL"
  },
  "interpretation" : [{
    "coding" : [{
      "system" : "http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation",
      "code" : "N",
      "display" : "Normal"
    }],
    "text" : "Normal"
  }],
  "specimen" : {
    "reference" : "Specimen/specimen-example-whole-blood",
    "display" : "Whole Blood Specimen Example"
  },
  "referenceRange" : [{
    "low" : {
      "value" : 4.1,
      "unit" : "10*6/uL",
      "system" : "http://unitsofmeasure.org",
      "code" : "10*6/uL"
    },
    "high" : {
      "value" : 6.1,
      "unit" : "10*6/uL",
      "system" : "http://unitsofmeasure.org",
      "code" : "10*6/uL"
    },
    "type" : {
      "coding" : [{
        "system" : "http://terminology.hl7.org/CodeSystem/referencerange-meaning",
        "code" : "normal",
        "display" : "Normal Range"
      }],
      "text" : "Normal Range"
    }
  }]
}

```
