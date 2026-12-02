# DXA Femur-L ArMass BMD Example - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **DXA Femur-L ArMass BMD Example**

## Example Observation: DXA Femur-L ArMass BMD Example

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Profile: [US Core Observation Clinical Result Profile](StructureDefinition-us-core-observation-clinical-result.md) version: 9.0.0

**status**: Final

**category**: Imaging

**code**: DXA Femur-L ArMass BMD

**subject**: [Amy Shaw](Patient-example.md)

**encounter**: Bone Scan

**effective**: 2021-11-10 19:14:41-0800

**performer**: [Dr Ronald Bone](Practitioner-practitioner-1.md)

**value**: 0.631 g/cm2 (Details: UCUM codeg/cm2 = 'g/cm2')



## Resource Content

```json
{
  "resourceType" : "Observation",
  "id" : "dxa-femur-l-armass-bmd",
  "meta" : {
    "profile" : ["http://hl7.org/fhir/us/core/StructureDefinition/us-core-observation-clinical-result|9.0.0"]
  },
  "status" : "final",
  "category" : [{
    "coding" : [{
      "system" : "http://terminology.hl7.org/CodeSystem/observation-category",
      "code" : "imaging",
      "display" : "Imaging"
    }],
    "text" : "Imaging"
  }],
  "code" : {
    "coding" : [{
      "system" : "http://loinc.org",
      "code" : "80954-1",
      "display" : "DXA Femur-L ArMass BMD"
    }],
    "text" : "DXA Femur-L ArMass BMD"
  },
  "subject" : {
    "reference" : "Patient/example",
    "display" : "Amy Shaw"
  },
  "encounter" : {
    "display" : "Bone Scan"
  },
  "effectiveDateTime" : "2021-11-10T19:14:41.088720-08:00",
  "performer" : [{
    "reference" : "Practitioner/practitioner-1",
    "display" : "Dr Ronald Bone"
  }],
  "valueQuantity" : {
    "value" : 0.631,
    "unit" : "g/cm2",
    "system" : "http://unitsofmeasure.org",
    "code" : "g/cm2"
  }
}

```
