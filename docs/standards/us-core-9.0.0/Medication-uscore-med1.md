# Uscore Med1 Example - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **Uscore Med1 Example**

## Example Medication: Uscore Med1 Example

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Profile: [US Core Medication Profile](StructureDefinition-us-core-medication.md) version: 9.0.0

**code**: Prinivil (lisinopril) oral 10 mg



## Resource Content

```json
{
  "resourceType" : "Medication",
  "id" : "uscore-med1",
  "meta" : {
    "profile" : ["http://hl7.org/fhir/us/core/StructureDefinition/us-core-medication|9.0.0"]
  },
  "code" : {
    "coding" : [{
      "system" : "http://www.nlm.nih.gov/research/umls/rxnorm",
      "code" : "206765",
      "display" : "lisinopril 10 MG Oral Tablet [Prinivil]"
    }],
    "text" : "Prinivil (lisinopril) oral 10 mg"
  }
}

```
