# Serum BUN Example - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **Serum BUN Example**

## Example Observation: Serum BUN Example

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

*This example may lack required data for laboratory results transmitted by a laboratory certified to perform testing on human specimens under the [Clinical Laboratory Improvement Amendments (CLIA)](http://www.cdc.gov/clia/).

Last updated: 2005-07-05 15:29:58+0000

Profile: [US Core Laboratory Result Observation Profile](StructureDefinition-us-core-observation-lab.md) version: 9.0.0

**status**: Final

**category**: Laboratory

**code**: Urea Nitrogen (BUN), Blood

**subject**: [Amy Shaw](Patient-example.md)

**effective**: 2005-07-05

**performer**: [Dr Ronald Bone](Practitioner-practitioner-1.md)

**value**: 10 mg/dL

**interpretation**: Normal

**specimen**: [Serum specimen](Specimen-specimen-example-serum.md)

### ReferenceRanges

| | | | |
| :--- | :--- | :--- | :--- |
| - | **Low** | **High** | **Type** |
| * | 5 mg/dL (Details: UCUM codemg/dL = 'mg/dL') | 20 mg/dL (Details: UCUM codemg/dL = 'mg/dL') | Normal Range |



## Resource Content

```json
{
  "resourceType" : "Observation",
  "id" : "serum-bun",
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
      "code" : "3094-0",
      "display" : "BUN SerPl-mCnc"
    }],
    "text" : "Urea Nitrogen (BUN), Blood"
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
    "value" : 10,
    "unit" : "mg/dL",
    "system" : "http://unitsofmeasure.org"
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
    "reference" : "Specimen/specimen-example-serum",
    "display" : "Serum specimen"
  },
  "referenceRange" : [{
    "low" : {
      "value" : 5,
      "unit" : "mg/dL",
      "system" : "http://unitsofmeasure.org",
      "code" : "mg/dL"
    },
    "high" : {
      "value" : 20,
      "unit" : "mg/dL",
      "system" : "http://unitsofmeasure.org",
      "code" : "mg/dL"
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
