# FamilyMemberHistory Example - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **FamilyMemberHistory Example**

## Example FamilyMemberHistory: FamilyMemberHistory Example

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Profile: [US Core FamilyMemberHistory Profile](StructureDefinition-us-core-familymemberhistory.md) version: 9.0.0

**US Core FamilyMemberHistory Recorder Extension**: [Practitioner Ronald Bone ](Practitioner-practitioner-1.md)

**status**: Completed

**patient**: [Amy V. Shaw](Patient-example.md)

**date**: 2011-03-18

**relationship**: father

### Conditions

| | |
| :--- | :--- |
| - | **Code** |
| * | Chronic kidney disease (CKD) |



## Resource Content

```json
{
  "resourceType" : "FamilyMemberHistory",
  "id" : "familymemberhistory-example",
  "meta" : {
    "profile" : ["http://hl7.org/fhir/us/core/StructureDefinition/us-core-familymemberhistory|9.0.0"]
  },
  "extension" : [{
    "url" : "http://hl7.org/fhir/us/core/StructureDefinition/us-core-familymemberhistory-recorder",
    "valueReference" : {
      "reference" : "Practitioner/practitioner-1"
    }
  }],
  "status" : "completed",
  "patient" : {
    "reference" : "Patient/example",
    "display" : "Amy V. Shaw"
  },
  "date" : "2011-03-18",
  "relationship" : {
    "coding" : [{
      "system" : "http://terminology.hl7.org/CodeSystem/v3-RoleCode",
      "code" : "FTH",
      "display" : "father"
    }]
  },
  "condition" : [{
    "code" : {
      "coding" : [{
        "system" : "http://snomed.info/sct",
        "version" : "http://snomed.info/sct/731000124108",
        "code" : "709044004",
        "display" : "Chronic kidney disease (disorder)"
      }],
      "text" : "Chronic kidney disease (CKD)"
    }
  }]
}

```
