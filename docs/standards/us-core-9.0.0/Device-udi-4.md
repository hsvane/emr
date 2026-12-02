# Device Infusion Pump Example - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **Device Infusion Pump Example**

## Example Device: Device Infusion Pump Example

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Profile: [US Core Device Profile](StructureDefinition-us-core-device.md) version: 9.0.0

### UdiCarriers

| | | | |
| :--- | :--- | :--- | :--- |
| - | **DeviceIdentifier** | **CarrierHRF** | **EntryType** |
| * | 00812345678901 | (01)00812345678901(11)240115(10)LOT789XYZ(21)IP2000-123456 | Barcode |

**status**: Active

**manufacturer**: ExampleMed Inc.

**manufactureDate**: 2024-01-15

**lotNumber**: LOT789XYZ

**serialNumber**: IP2000-123456

### DeviceNames

| | | |
| :--- | :--- | :--- |
| - | **Name** | **Type** |
| * | ExampleMed IP-2000 | Manufacturer name |

**modelNumber**: IP-2000

**type**: Intravenous Infusion Pump

**patient**: [Amy Shaw](Patient-example.md)



## Resource Content

```json
{
  "resourceType" : "Device",
  "id" : "udi-4",
  "meta" : {
    "profile" : ["http://hl7.org/fhir/us/core/StructureDefinition/us-core-device|9.0.0"]
  },
  "udiCarrier" : [{
    "deviceIdentifier" : "00812345678901",
    "carrierHRF" : "(01)00812345678901(11)240115(10)LOT789XYZ(21)IP2000-123456",
    "entryType" : "barcode"
  }],
  "status" : "active",
  "manufacturer" : "ExampleMed Inc.",
  "manufactureDate" : "2024-01-15",
  "lotNumber" : "LOT789XYZ",
  "serialNumber" : "IP2000-123456",
  "deviceName" : [{
    "name" : "ExampleMed IP-2000",
    "type" : "manufacturer-name"
  }],
  "modelNumber" : "IP-2000",
  "type" : {
    "coding" : [{
      "system" : "http://snomed.info/sct",
      "version" : "http://snomed.info/sct/731000124108",
      "code" : "433296005",
      "display" : "Infusion pump for intravenous fluids (physical object)"
    }],
    "text" : "Intravenous Infusion Pump"
  },
  "patient" : {
    "reference" : "Patient/example",
    "display" : "Amy Shaw"
  }
}

```
