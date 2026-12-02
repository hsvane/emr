# Prosthetic Knee Example - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **Prosthetic Knee Example**

## Example Device: Prosthetic Knee Example

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Profile: [US Core Device Profile](StructureDefinition-us-core-device.md) version: 9.0.0

### UdiCarriers

| | | | |
| :--- | :--- | :--- | :--- |
| - | **DeviceIdentifier** | **CarrierHRF** | **EntryType** |
| * | 987979879879 | (01)987979879879(11)191015(17)220101(10)M320(21)AC221 | RFID |

**status**: Active

**manufacturer**: ACME Biomedical

**manufactureDate**: 2019-10-15

**expirationDate**: 2022-01-01

**lotNumber**: M320

**serialNumber**: AC221

### DeviceNames

| | | |
| :--- | :--- | :--- |
| - | **Name** | **Type** |
| * | ACME Knee Replacement Device | UDI Label name |

**modelNumber**: 1.0

**type**: Knee joint prosthesis

**patient**: [Amy V. Shaw](Patient-example.md)



## Resource Content

```json
{
  "resourceType" : "Device",
  "id" : "udi-3",
  "meta" : {
    "profile" : ["http://hl7.org/fhir/us/core/StructureDefinition/us-core-device|9.0.0"]
  },
  "udiCarrier" : [{
    "deviceIdentifier" : "987979879879",
    "carrierHRF" : "(01)987979879879(11)191015(17)220101(10)M320(21)AC221",
    "entryType" : "rfid"
  }],
  "status" : "active",
  "manufacturer" : "ACME Biomedical",
  "manufactureDate" : "2019-10-15",
  "expirationDate" : "2022-01-01",
  "lotNumber" : "M320",
  "serialNumber" : "AC221",
  "deviceName" : [{
    "name" : "ACME Knee Replacement Device",
    "type" : "udi-label-name"
  }],
  "modelNumber" : "1.0",
  "type" : {
    "coding" : [{
      "system" : "http://snomed.info/sct",
      "version" : "http://snomed.info/sct/731000124108",
      "code" : "109228008",
      "display" : "Knee joint prosthesis"
    }],
    "text" : "Knee joint prosthesis"
  },
  "patient" : {
    "reference" : "Patient/example",
    "display" : "Amy V. Shaw"
  }
}

```
