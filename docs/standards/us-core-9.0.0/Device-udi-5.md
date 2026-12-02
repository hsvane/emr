# Device Walker Example - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **Device Walker Example**

## Example Device: Device Walker Example

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Profile: [US Core Device Profile](StructureDefinition-us-core-device.md) version: 9.0.0

**status**: Active

**manufacturer**: ACME Biomedical

**serialNumber**: AC22112345

### DeviceNames

| | | |
| :--- | :--- | :--- |
| - | **Name** | **Type** |
| * | ACME basics folding walker | Manufacturer name |

**modelNumber**: 1.0

**type**: Walker

**patient**: [Amy V. Shaw](Patient-example.md)



## Resource Content

```json
{
  "resourceType" : "Device",
  "id" : "udi-5",
  "meta" : {
    "profile" : ["http://hl7.org/fhir/us/core/StructureDefinition/us-core-device|9.0.0"]
  },
  "status" : "active",
  "manufacturer" : "ACME Biomedical",
  "serialNumber" : "AC22112345",
  "deviceName" : [{
    "name" : "ACME basics folding walker",
    "type" : "manufacturer-name"
  }],
  "modelNumber" : "1.0",
  "type" : {
    "coding" : [{
      "system" : "http://snomed.info/sct",
      "version" : "http://snomed.info/sct/731000124108",
      "code" : "467068002",
      "display" : "Basic walking frame, foldable (physical object)"
    }],
    "text" : "Walker"
  },
  "patient" : {
    "reference" : "Patient/example",
    "display" : "Amy V. Shaw"
  }
}

```
