# ServiceRequest DNR Example - US Core Implementation Guide v9.0.0

* [**Table of Contents**](toc.md)
* [**Artifacts Summary**](artifacts.md)
* **ServiceRequest DNR Example**

## Example ServiceRequest: ServiceRequest DNR Example

| |
| :--- |
| *Page standards status:*[Informative](http://hl7.org/fhir/R4/versions.html#std-process) |

Profile: [US Core ServiceRequest Profile](StructureDefinition-us-core-servicerequest.md) version: 9.0.0

**status**: Active

**intent**: Directive

**category**: PMO derived order, Cardiopulmonary resuscitation orders

**code**: No CPR: Do Not Attempt Resuscitation

**orderDetail**: Patient has explicitly declined CPR per advance directive discussion

**subject**: [Amy V. Baxter](Patient-example.md)

**encounter**: [Encounter: status = in-progress; class = inpatient encounter (v3 Code System ActCode#IMP); type = Unknown (qualifier value)](Encounter-1036.md)

**occurrence**: 2025-08-26 --> (ongoing)

**authoredOn**: 2025-08-26

**requester**: [Dr. Ronald Bone](Practitioner-practitioner-1.md)

**reasonCode**: Terminal illness

**reasonReference**: [US Core ADI DocumentReference for POLST](DocumentReference-polst.md)



## Resource Content

```json
{
  "resourceType" : "ServiceRequest",
  "id" : "servicerequest-dnr-example1",
  "meta" : {
    "profile" : ["http://hl7.org/fhir/us/core/StructureDefinition/us-core-servicerequest|9.0.0"]
  },
  "status" : "active",
  "intent" : "directive",
  "category" : [{
    "coding" : [{
      "system" : "http://hl7.org/fhir/us/core/CodeSystem/us-core-category",
      "code" : "PMO",
      "display" : "Portable Medical Order (PMO)"
    }],
    "text" : "PMO derived order"
  },
  {
    "coding" : [{
      "system" : "http://loinc.org",
      "code" : "100822-6",
      "display" : "Cardiopulmonary resuscitation orders"
    }],
    "text" : "Cardiopulmonary resuscitation orders"
  }],
  "code" : {
    "coding" : [{
      "system" : "http://loinc.org",
      "code" : "LA33471-6",
      "display" : "No CPR: Do Not Attempt Resuscitation."
    }],
    "text" : "No CPR: Do Not Attempt Resuscitation"
  },
  "orderDetail" : [{
    "text" : "Patient has explicitly declined CPR per advance directive discussion"
  }],
  "subject" : {
    "reference" : "Patient/example",
    "display" : "Amy V. Baxter"
  },
  "encounter" : {
    "reference" : "Encounter/1036"
  },
  "occurrencePeriod" : {
    "start" : "2025-08-26"
  },
  "authoredOn" : "2025-08-26",
  "requester" : {
    "reference" : "Practitioner/practitioner-1",
    "display" : "Dr. Ronald Bone"
  },
  "reasonCode" : [{
    "coding" : [{
      "system" : "http://snomed.info/sct",
      "version" : "http://snomed.info/sct/731000124108",
      "code" : "300936002",
      "display" : "Terminal illness"
    }],
    "text" : "Terminal illness"
  }],
  "reasonReference" : [{
    "reference" : "DocumentReference/polst",
    "display" : "US Core ADI DocumentReference for POLST"
  }]
}

```
