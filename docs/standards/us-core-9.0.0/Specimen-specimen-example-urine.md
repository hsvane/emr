# Urine Specimen Example - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **Urine Specimen Example**

## Example Specimen: Urine Specimen Example

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Profile: [US Core Specimen Profile](StructureDefinition-us-core-specimen.md) version: 9.0.0

**accessionIdentifier**: `http://acme.com/labs/accession-ids`/20220927-00125

**type**: Urine specimen

**subject**: [Amy V. Baxter (no stated gender), DoB: 1987-02-20 ( Medical Record Number: 1032702 (use: usual, ))](Patient-example.md)

### Collections

| | |
| :--- | :--- |
| - | **Collected[x]** |
| * | 2022-09-27 18:07:12+0000 |

### Containers

| | |
| :--- | :--- |
| - | **Type** |
| * | 100mL Sterile Polycup |



## Resource Content

```json
{
  "resourceType" : "Specimen",
  "id" : "specimen-example-urine",
  "meta" : {
    "profile" : ["http://hl7.org/fhir/us/core/StructureDefinition/us-core-specimen|9.0.0"]
  },
  "accessionIdentifier" : {
    "system" : "http://acme.com/labs/accession-ids",
    "value" : "20220927-00125"
  },
  "type" : {
    "coding" : [{
      "system" : "http://snomed.info/sct",
      "version" : "http://snomed.info/sct/731000124108",
      "code" : "122575003",
      "display" : "Urine specimen"
    },
    {
      "system" : "http://terminology.hl7.org/CodeSystem/v2-0487",
      "code" : "UR",
      "display" : "Urine"
    }]
  },
  "subject" : {
    "reference" : "Patient/example"
  },
  "collection" : {
    "collectedDateTime" : "2022-09-27T18:07:12Z"
  },
  "container" : [{
    "type" : {
      "text" : "100mL Sterile Polycup"
    }
  }]
}

```
