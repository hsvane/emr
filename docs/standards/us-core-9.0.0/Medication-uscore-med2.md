# Uscore Med2 Example - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **Uscore Med2 Example**

## Example Medication: Uscore Med2 Example

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Profile: [US Core Medication Profile](StructureDefinition-us-core-medication.md) version: 9.0.0

**code**: Nizatidine 15 MG/ML Oral Solution [Axid]



## Resource Content

```json
{
  "resourceType" : "Medication",
  "id" : "uscore-med2",
  "meta" : {
    "profile" : ["http://hl7.org/fhir/us/core/StructureDefinition/us-core-medication|9.0.0"]
  },
  "code" : {
    "coding" : [{
      "system" : "http://www.nlm.nih.gov/research/umls/rxnorm",
      "code" : "582620",
      "display" : "Nizatidine 15 MG/ML Oral Solution [Axid]"
    }],
    "text" : "Nizatidine 15 MG/ML Oral Solution [Axid]"
  }
}

```
