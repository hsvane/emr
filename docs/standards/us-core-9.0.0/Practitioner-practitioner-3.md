# Practitioner 3 Example - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **Practitioner 3 Example**

## Example Practitioner: Practitioner 3 Example

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Profile: [US Core Practitioner Profile](StructureDefinition-us-core-practitioner.md) version: 9.0.0

**identifier**: [United States National Provider Identifier](http://terminology.hl7.org/7.1.0/NamingSystem-npi.html)/1245319599, [National Council of State Boards of Nursing (NCSBN) ID](http://terminology.hl7.org/7.1.0/NamingSystem-NCSBNID.html)/87654321

**name**: Nancy Nurse (Official)

**telecom**: [Nurse.Nancy@direct.ExampleMedicalPractice.net](mailto:Nurse.Nancy@direct.ExampleMedicalPractice.net)

**address**: 1080 FIRST COLONIAL RD VIRGINIA BEACH VA 21454-2406 (work)



## Resource Content

```json
{
  "resourceType" : "Practitioner",
  "id" : "practitioner-3",
  "meta" : {
    "profile" : ["http://hl7.org/fhir/us/core/StructureDefinition/us-core-practitioner|9.0.0"]
  },
  "identifier" : [{
    "system" : "http://hl7.org/fhir/sid/us-npi",
    "value" : "1245319599"
  },
  {
    "system" : "http://terminology.hl7.org/NamingSystem/NCSBNID",
    "value" : "87654321"
  }],
  "name" : [{
    "use" : "official",
    "family" : "Nurse",
    "given" : ["Nancy"],
    "suffix" : ["RN"]
  }],
  "telecom" : [{
    "extension" : [{
      "url" : "http://hl7.org/fhir/us/core/StructureDefinition/us-core-direct",
      "valueBoolean" : true
    }],
    "system" : "email",
    "value" : "Nurse.Nancy@direct.ExampleMedicalPractice.net",
    "use" : "work"
  }],
  "address" : [{
    "use" : "work",
    "line" : ["1080 FIRST COLONIAL RD"],
    "city" : "VIRGINIA BEACH",
    "state" : "VA",
    "postalCode" : "21454-2406"
  }]
}

```
