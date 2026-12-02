# Defibrillator Device Example - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **Defibrillator Device Example**

## Example Device: Defibrillator Device Example

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Profile: [US Core Device Profile](StructureDefinition-us-core-device.md) version: 9.0.0

### UdiCarriers

| | | | |
| :--- | :--- | :--- | :--- |
| - | **DeviceIdentifier** | **CarrierHRF** | **EntryType** |
| * | 99863313444316 | (01)99863313444316(17)220101(10)M320(21)AC221 | RFID |

**status**: Active

**manufacturer**: ACME Biomedical

**expirationDate**: 2022-01-01

**lotNumber**: M320

**serialNumber**: AC221

### DeviceNames

| | | |
| :--- | :--- | :--- |
| - | **Name** | **Type** |
| * | ACME Defibrillator Analyzer, with Transcutaneous Pacemaker Input | UDI Label name |

**modelNumber**: 1.0

**type**: Defibrillator

**patient**: [Amy V. Shaw](Patient-example.md)



## Resource Content

```json
{
  "resourceType" : "Device",
  "id" : "udi-2",
  "meta" : {
    "profile" : ["http://hl7.org/fhir/us/core/StructureDefinition/us-core-device|9.0.0"]
  },
  "udiCarrier" : [{
    "deviceIdentifier" : "99863313444316",
    "carrierHRF" : "(01)99863313444316(17)220101(10)M320(21)AC221",
    "entryType" : "rfid"
  }],
  "status" : "active",
  "manufacturer" : "ACME Biomedical",
  "expirationDate" : "2022-01-01",
  "lotNumber" : "M320",
  "serialNumber" : "AC221",
  "deviceName" : [{
    "name" : "ACME Defibrillator Analyzer, with Transcutaneous Pacemaker Input",
    "type" : "udi-label-name"
  }],
  "modelNumber" : "1.0",
  "type" : {
    "coding" : [{
      "system" : "http://snomed.info/sct",
      "version" : "http://snomed.info/sct/731000124108",
      "code" : "19257004",
      "display" : "Defibrillator, device"
    }],
    "text" : "Defibrillator"
  },
  "patient" : {
    "reference" : "Patient/example",
    "display" : "Amy V. Shaw"
  }
}

```
