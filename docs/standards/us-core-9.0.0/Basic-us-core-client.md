# Resource us-core-client



## Resource Content

```json
{
  "resourceType" : "Basic",
  "id" : "us-core-client",
  "extension" : [{
    "url" : "http://hl7.org/fhir/StructureDefinition/structuredefinition-wg",
    "valueCode" : "cgp"
  },
  {
    "url" : "http://hl7.org/fhir/StructureDefinition/structuredefinition-fmm",
    "valueInteger" : 3,
    "_valueInteger" : {
      "extension" : [{
        "url" : "http://hl7.org/fhir/StructureDefinition/structuredefinition-conformance-derivedFrom",
        "valueCanonical" : "http://hl7.org/fhir/us/core/ImplementationGuide/hl7.fhir.us.core"
      }]
    }
  },
  {
    "url" : "http://hl7.org/fhir/StructureDefinition/structuredefinition-standards-status",
    "valueCode" : "trial-use",
    "_valueCode" : {
      "extension" : [{
        "url" : "http://hl7.org/fhir/StructureDefinition/structuredefinition-conformance-derivedFrom",
        "valueCanonical" : "http://hl7.org/fhir/us/core/ImplementationGuide/hl7.fhir.us.core"
      }]
    }
  },
  {
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.url",
    "valueUri" : "http://hl7.org/fhir/us/core/Requirements/us-core-client"
  },
  {
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.version",
    "valueString" : "9.0.0"
  },
  {
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.name",
    "valueString" : "USCoreClientRequirements"
  },
  {
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.title",
    "valueString" : "US Core Client Requirements"
  },
  {
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.status",
    "valueCode" : "draft"
  },
  {
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.date",
    "valueDateTime" : "2026-05-31T03:27:50+10:00"
  },
  {
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.publisher",
    "valueString" : "HL7 International / Cross-Group Projects"
  },
  {
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.contact",
    "valueContactDetail" : {
      "name" : "HL7 International / Cross-Group Projects",
      "telecom" : [{
        "system" : "url",
        "value" : "http://www.hl7.org/Special/committees/cgp"
      },
      {
        "system" : "email",
        "value" : "cgp@lists.HL7.org"
      }]
    }
  },
  {
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.description",
    "valueMarkdown" : "This [Requirements](https://hl7.org/fhir/R5/requirements.html) resource lists the US Core Requestor (Client) requirements defined in the US Core Implementation Guide narrative sections. These requirements represent the regulatory, business, functional, and technical specifications that design artifacts must meet to ensure interoperability."
  },
  {
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.jurisdiction",
    "valueCodeableConcept" : {
      "coding" : [{
        "system" : "urn:iso:std:iso:3166",
        "code" : "US"
      }]
    }
  },
  {
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.actor",
    "_valueCanonical" : {
      "extension" : [{
        "url" : "http://hl7.org/fhir/StructureDefinition/display",
        "valueString" : "US Core Requestor (Clients including Certifying Systems)"
      }]
    }
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0022"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "[When populating a coded element with a [required binding](http://hl7.org/fhir/R4/terminologies.html#required) to a ValueSet definition] US Core Requestors **SHALL** be capable of processing the code [from the required binding ValueSet]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "general-requirements.html#required-bindings-for-coded-elements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "general-requirements.html#CONF-0022"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0028"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "US Core Requestors **SHALL** be  capable of processing the code in ['DataElement.code.code' or text in 'DataElement.code.text' for a DataElement.code that has an extensible binding]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "general-requirements.html#extensible-binding-for-coded-elements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "general-requirements.html#CONF-0028"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0032"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "Clients **SHALL** be  able to process [elements that are] [Mandatory](https://hl7.org/fhir/us/core/must-support.html) or [Must Support elements](https://hl7.org/fhir/us/core/must-support.html)"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "general-requirements.html#modifier-elements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "general-requirements.html#CONF-0032"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0035"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "receivers **SHOULD** accept instances that ... contain unexpected data elements  [[definition](http://hl7.org/fhir/R4/conformance-rules.html#isModifier)]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "general-requirements.html#modifier-elements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "general-requirements.html#CONF-0035"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0036"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD-NOT"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "receivers **SHOULD NOT** accept instances that ... contain unexpected data elements … when those elements are modifier elements [[definition](http://hl7.org/fhir/R4/conformance-rules.html#isModifier)]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "general-requirements.html#modifier-elements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "general-requirements.html#CONF-0036"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0037"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "Unless a Client determines they can process [a resource with a modifier] safely, rejection is typically the only safe action if unexpected modifier elements are present."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "general-requirements.html#modifier-elements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "general-requirements.html#CONF-0037"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0053"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "When searching using the `token` type searchparameter [(how to search by token)](http://hl7.org/fhir/R4/search.html#token) The Client **SHALL** provide at least a code value"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "general-requirements.html#fhir-restful-search-api-requirements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "general-requirements.html#CONF-0053"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0054"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "MAY"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "When searching using the `token` type searchparameter [(how to search by token)](http://hl7.org/fhir/R4/search.html#token) The Client … **MAY**  provide both the system and code values."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "general-requirements.html#fhir-restful-search-api-requirements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "general-requirements.html#CONF-0054"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0056"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "When searching using the `reference` type searchparameter [(how to search by reference)](http://hl7.org/fhir/R4/search.html#reference) The Client **SHALL** provide at least an id value"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "general-requirements.html#fhir-restful-search-api-requirements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "general-requirements.html#CONF-0056"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0057"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "MAY"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "When searching using the `reference` type searchparameter [(how to search by reference)](http://hl7.org/fhir/R4/search.html#reference) The Client … **MAY**  provide both the Type and id values."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "general-requirements.html#fhir-restful-search-api-requirements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "general-requirements.html#CONF-0057"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0059"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "When searching using the `date` type searchparameter [(how to search by date)](http://hl7.org/fhir/R4/search.html#date) The Client **SHALL** provide values precise to the day for elements of datatype `date`"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "general-requirements.html#fhir-restful-search-api-requirements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "general-requirements.html#CONF-0059"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0060"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "When searching using the `date` type searchparameter [(how to search by date)](http://hl7.org/fhir/R4/search.html#date) The Client **SHALL** provide values precise … to the second + time offset for elements of datatype `dateTime`."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "general-requirements.html#fhir-restful-search-api-requirements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "general-requirements.html#CONF-0060"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0076"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "For querying and reading US Core Profiles, Must Support on any profile data element **SHALL** be interpreted as follows…:\n\nUS Core Requestors **SHALL** be capable of processing resource instances containing the data elements without generating an error or causing the application to fail."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "must-support.html#must-support-elements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "must-support.html#CONF-0076"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0079"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "For querying and reading US Core Profiles, Must Support on any profile data element **SHALL** be interpreted as follows…:\n\nWhen querying US Core Responders, US Core Requestors **SHALL** interpret missing data elements within resource instances as data not present in the US Core Responder’s system."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "must-support.html#must-support-elements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "must-support.html#CONF-0079"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0082"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "For querying and reading US Core Profiles, Must Support on any profile data element **SHALL** be interpreted as follows…:\n\nUS Core Requestors **SHALL** be able to process resource instances containing data elements asserting missing information."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "must-support.html#must-support-elements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "must-support.html#CONF-0082"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0083"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "Implementors [US Core Requestors] seeking ONC certification [in the ONC IT Health Certification program] **SHALL** interpret Additional USCDI Requirements as Must Support elements as documented above and below;"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "must-support.html#additional-uscdi-requirements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "must-support.html#CONF-0083"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0085"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "Implementors [US Core Requestors] [not] seeking ONC certification [in the ONC IT Health Certification program] **SHALL** interpret Additional USCDI Requirements as … optional."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "must-support.html#additional-uscdi-requirements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "must-support.html#CONF-0085"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0092"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "[W]hen claiming conformance [to a profile with a must support primitive element] … US Core requestors **SHALL** be  capable of processing the value [of the primitive element]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "must-support.html#must-support---primitive-elements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "must-support.html#CONF-0092"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0098"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "When claiming conformance [to a must support complex element with no must support sub-elements] … US Core Requestors **SHALL** be  capable of processing a value in [the complex element]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "must-support.html#must-support---complex-elements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "must-support.html#CONF-0098"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0100"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "When claiming conformance [to a must support complex element with one or more must support sub-elements] … US Core Requestors **SHALL** be  capable of processing a values in [each must support sub-element]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "must-support.html#must-support---complex-elements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "must-support.html#CONF-0100"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0102"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "MAY"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "Systems [US Core Requestors] can support the other elements [of a complex element, not labeled as a Must Support], but this is not a requirement of US Core"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "must-support.html#must-support---complex-elements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "must-support.html#CONF-0102"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0106"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "When a Reference type element is labeled as *Must Support*, has multiple target profiles referenced, and specific targets are labeled as *Must Support*,\"\n...\n\n- US Core Responders **SHALL** be capable of providing [such an element] with a valid reference to [all listed Must Support profile(s).]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "must-support.html#must-support---resource-references",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "must-support.html#CONF-0106"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0108"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "MAY"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "Systems [US Core Requestors] can support other [resource] references [other than those labeled as Must Support], but this is not a requirement of US Core"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "must-support.html#must-support---resource-references",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "must-support.html#CONF-0108"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0110"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "When a Reference type element is labeled as *Must Support* and has a single target profile referenced\n...\n- US Core Responders **SHALL** be capable of providing [such an element] with a valid reference to [the Must Support Profile.]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "must-support.html#must-support---resource-references",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "must-support.html#CONF-0110"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0112"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "[If a profile has] a Must Support element [with] a choice of datatypes for its content [and some of] the datatypes … are labeled as Must Support\n… When claiming conformance to [such a] profile:\n\n- US Core Requestors **SHALL** be capable of processing [the Must Support data type choice]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "must-support.html#must-support---choice-of-data-types",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "must-support.html#CONF-0112"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0113"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "MAY"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "[If a profile has] a Must Support element [with] a choice of datatypes for its content [and some of] the datatypes … are labeled as Must Support[, or a profile has] an Additional USCDI element [with] a choice of datatypes for its content [and some of] the datatypes … are labeled as Additional USCDI\n\n…\n\n[US Core Requestors] **MAY**  support ... processing other [data type] choice elements (such as Observation.effectivePeriod), but this is not a requirement of US Core."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "must-support.html#must-support---choice-of-data-types",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "must-support.html#CONF-0113"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0116"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "There are several instances in this Guide where there is a choice of supporting one or another profile element to meet the Must Support or Additional USCDI requirement. In such cases, … the Client application **SHALL** support all elements."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "must-support.html#must-support---choice-of-profile-elements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "must-support.html#CONF-0116"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0122"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "Implementations [US Core Requestors] supporting Backend Services – for example, to meet US EHR certification requirements [of the ONC IT Health Certification program]- **SHALL**  include support for the Client-confidential-asymmetric capability and system/scopes."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "scopes.html#capabilities-for-implementations-supporting-backend-services",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "scopes.html#CONF-0122"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0127"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "US Core Clients **SHOULD**follow the [principle of least privilege](https://en.wikipedia.org/wiki/Principle_of_least_privilege) and access only the necessary resources."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "scopes.html#smart-scopes",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "scopes.html#CONF-0127"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0172"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "US Core requires ... additional metadata [to be available through the Server's [Well-Known Uniform Resource Identifier (URI)](https://hl7.org/fhir/smart-app-launch/STU2/conformance.html#using-well-known)]: ... [in] `scopes_supported` [the] array of scopes a Client **MAY** request. The app **SHOULD** inspect the returned scopes and accommodate the differences from the scopes it asked for and registered."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "scopes.html#additional-us-core-requirements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "scopes.html#CONF-0172"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0194"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "MAY"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "[When Clients request a resource in a specific language] Clients **MAY**   request language/locale using the http [Accept-Language](https://www.ietf.org/rfc/rfc2616.txt) header."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "general-guidance.html#language-support",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "general-guidance.html#CONF-0194"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0226"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "MAY"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "Systems [Clients] **MAY** support other [DiagnosticReport] categories as well."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "clinical-notes.html#support-requirements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "clinical-notes.html#CONF-0226"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0232"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "MAY"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "a Client **MAY**  determine the note and report types supported by a Server by invoking the standard FHIR Value Set Expansion ([$expand](http://hl7.org/fhir/R4/valueset-operation-expand.html)) operation defined in the FHIR R4 specification."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "clinical-notes.html#support-requirements",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "clinical-notes.html#CONF-0232"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0251"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The Client application MUST support all methods [for referencing a medication resource: returned bundle, as an external resource, or as a [contained](http://hl7.org/fhir/R4/references.html#contained) resource]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "medication-list.html#options-for-representing-medication",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "medication-list.html#CONF-0251"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0264"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "To provide a list of a patient’s medications, it **MAY** be necessary to “de-duplicate” them. The de-duplication activity ... **SHOULD** be provided by the Client."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "medication-list.html#de-duplication-of-data",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "medication-list.html#CONF-0264"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0275"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "MAY"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "API consumers **MAY**  query by category  when accessing patient information."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "screening-and-assessments.html#category-codes",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "screening-and-assessments.html#CONF-0275"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0286"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "Therefore, Client applications must plan on deduplication methods that rely on something other than a common identifier across FHIR versions."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "changes-between-versions.html#no-guarantee-that-resource-ids-are-preserved",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "changes-between-versions.html#CONF-0286"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0292"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The FHIR RESTful resource types supported in a DSTU2 implementation **SHOULD** be supported in a R4 implementation"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "changes-between-versions.html#expectation-that-data-is-preserved-between-versions",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "changes-between-versions.html#CONF-0292"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0293"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The FHIR RESTful resource types supported in a DSTU2 implementation **SHOULD** be supported in a R4 implementation [with the] exception [of]\nMedicationStatement **MAY** be deprecated, and the data **SHOULD** be mapped to MedicationRequest."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "changes-between-versions.html#expectation-that-data-is-preserved-between-versions",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "changes-between-versions.html#CONF-0293"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0294"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The FHIR RESTful resource types supported in a DSTU2 implementation **SHOULD** be supported in a R4 implementation [with the] exception [of]\nCare teams as represented by CarePlan in DSTU2 **SHOULD** be replaced by and the data mapped to CareTeam in R4"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "changes-between-versions.html#expectation-that-data-is-preserved-between-versions",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "changes-between-versions.html#CONF-0294"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0299"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "When updating between versions, Clients **SHOULD** consider the impact of any changes to data visualization on the usability for the end user and the maintenance of data integrity."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "changes-between-versions.html#expectation-that-data-is-preserved-between-versions",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "changes-between-versions.html#CONF-0299"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0314"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "[C]lient application[s conforming to the US Core CareTeam profile] **SHALL** support [US Core Practitioner Profile]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-careteam.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-careteam.html#CONF-0314"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0315"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "[C]lient application[s conforming to the US Core CareTeam profile] **SHALL** support [US Core PractitionerRole Profile]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-careteam.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-careteam.html#CONF-0315"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0316"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "[C]lient application[s conforming to the US Core CareTeam profile] **SHALL** support [US Core RelatedPerson Profile]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-careteam.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-careteam.html#CONF-0316"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0369"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The Client application **SHALL** support [DocumentReference.attachment.url]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-documentreference.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-documentreference.html#CONF-0369"
        }]
      }
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-adi-documentreference.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-adi-documentreference.html#CONF-0369"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0370"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The Client application **SHALL** support [DocumentReference.attachment.data]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-documentreference.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-documentreference.html#CONF-0370"
        }]
      }
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-adi-documentreference.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-adi-documentreference.html#CONF-0370"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0376"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The Client application **SHALL** support [ Encounter.reasonCode]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-encounter.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-encounter.html#CONF-0376"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0377"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The Client application **SHALL** support [Encounter.reasonReference]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-encounter.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-encounter.html#CONF-0377"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0380"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The Client application **SHALL** support [Encounter.location.location]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-encounter.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-encounter.html#CONF-0380"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0381"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The Client application **SHALL** support [Encounter.serviceProvider]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-encounter.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-encounter.html#CONF-0381"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0388"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The Client application **SHALL** support ... Goal.startDate"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-goal.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-goal.html#CONF-0388"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0389"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The Client application **SHALL** support ... Goal.target.dueDate"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-goal.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-goal.html#CONF-0389"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0403"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The Client application **SHALL** support [using a code in .medicationCodeableConcept to represent medications when supporting the US Core MedicationDispense profile]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-medicationdispense.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-medicationdispense.html#CONF-0403"
        }]
      }
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-medicationrequest.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-medicationrequest.html#CONF-0403"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0404"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The Client application **SHALL** support [referencing a Medication resource in .medicationReferencet to represent medications when supporting the US Core MedicationDispense profile]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-medicationdispense.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-medicationdispense.html#CONF-0404"
        }]
      }
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-medicationrequest.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-medicationrequest.html#CONF-0404"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0409"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The Client application **SHALL** support [medicationRequest.reporedtBoolean]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-medicationrequest.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-medicationrequest.html#CONF-0409"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0410"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The Client application **SHALL** support [MedicationRequest.reportedReference]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-medicationrequest.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-medicationrequest.html#CONF-0410"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0412"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "[For organizations participating in the ONC Health IT Certification program,] the certifying Client application **SHALL** support [MedicationRequest.reasonCode.]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-medicationrequest.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-medicationrequest.html#CONF-0412"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0413"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "[For organizations participating in the ONC Health IT Certification program,] the certifying Client application **SHALL** support [MedicationRequest.reasonReference.]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-medicationrequest.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-medicationrequest.html#CONF-0413"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0415"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "[For organizations participating in the ONC Health IT Certification program,] Clients **SHALL** support all target resources in MedicationRequest.reasonReference."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-medicationrequest.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-medicationrequest.html#CONF-0415"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0476"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The Client application **SHALL** support both [the PractitionerRole profile and the Practitioner.address element]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-practitioner.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-practitioner.html#CONF-0476"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0483"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "[For organizations participating in the ONC Health IT Certification program] … Clients **SHALL** support ... US Core Procedure Profile for communicating the reason or justification for a referral as Additional USCDI Requirements"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-procedure.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-procedure.html#CONF-0483"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0485"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "[For organizations participating in the ONC Health IT Certification program,] The certifying Client application **SHALL** support both [Procedure.reasonCode and Procedure.reasonReference]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-procedure.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-procedure.html#CONF-0485"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0487"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "[For organizations participating in the ONC Health IT Certification program,] when using Procedure.reasonReference … Clients **SHALL** support all target resources in Procedure.reasonReference"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-procedure.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-procedure.html#CONF-0487"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0517"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "[For organizations participating in the ONC Health IT Certification program] … Clients **SHALL** support ... US Core ServiceRequest Profile for communicating the reason or justification for a referral as Additional USCDI Requirements"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-servicerequest.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-servicerequest.html#CONF-0517"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0519"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "[For organizations participating in the ONC Health IT Certification program,] The certifying Client application **SHALL** support both [ServiceRequest.reasonCode and ServiceRequest.reasonReference]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-servicerequest.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-servicerequest.html#CONF-0519"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0521"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "[For organizations participating in the ONC Health IT Certification program,] when using ServiceRequest.reasonReference … Clients **SHALL** support all target resources in ServiceRequest.reasonReference"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-servicerequest.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-servicerequest.html#CONF-0521"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0525"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The Client application **SHALL** support both [ Specimen.identifier and Specimen.accessionIdentifier]"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-specimen.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-specimen.html#CONF-0525"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0551"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "Systems **SHALL** establish a risk analysis and management regime that conforms with HIPAA security regulatory requirements"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "security.html#patient-privacy-and-security",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "security.html#CONF-0551"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0553"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "US Federal systems **SHOULD** conform with the risk management and mitigation requirements defined in NIST 800 series documents."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "security.html#patient-privacy-and-security",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "security.html#CONF-0553"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0555"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "US Federal systems … **SHOULD** include security category assignment following NIST 800-60 vol. 2 Appendix D.14."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "security.html#patient-privacy-and-security",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "security.html#CONF-0555"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0557"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The coordination of risk management and the related security and privacy controls … **SHOULD** be defined in the Business Associate Agreement when available."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "security.html#patient-privacy-and-security",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "security.html#CONF-0557"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0559"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "Systems **SHALL** reference a single time source to establish a common time base for security auditing and clinical data records among computing systems."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "security.html#patient-privacy-and-security",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "security.html#CONF-0559"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0561"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The selected time service **SHOULD** be documented in the Business Associate Agreement when available."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "security.html#patient-privacy-and-security",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "security.html#CONF-0561"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0563"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "Systems **SHALL** keep audit logs of the various transactions."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "security.html#patient-privacy-and-security",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "security.html#CONF-0563"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0565"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "Systems **SHALL** use TLS version 1.2 or higher for all transmissions not taking place over a secure network connection."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "security.html#patient-privacy-and-security",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "security.html#CONF-0565"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0567"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "US Federal systems **SHOULD** conform with FIPS PUB 140-2."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "security.html#patient-privacy-and-security",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "security.html#CONF-0567"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0569"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "Systems **SHALL** conform to [FHIR Communications Security](http://hl7.org/fhir/R4/security.html#http) requirements."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "security.html#patient-privacy-and-security",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "security.html#CONF-0569"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0571"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "For Authentication and Authorization, Systems **SHALL** support any [SMART App Launch version](http://hl7.org/fhir/smart-app-launch/history.html) for Client <-> Server interactions."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "security.html#patient-privacy-and-security",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "security.html#CONF-0571"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0573"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "Systems **SHALL**  implement consent requirements per their state, local, and institutional policies."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "security.html#patient-privacy-and-security",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "security.html#CONF-0573"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0575"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The Business Associate Agreements **SHOULD** document systems’ mutual consent requirements."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "security.html#patient-privacy-and-security",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "security.html#CONF-0575"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0577"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "Systems **SHOULD** provide Provenance statements using the [US Core Provenance Profile](https://hl7.org/fhir/us/core/STU8/StructureDefinition-us-core-provenance.html) resource and associated requirements."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "security.html#patient-privacy-and-security",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "security.html#CONF-0577"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0579"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "MAY"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "Systems **MAY**   implement the [FHIR Digital Signatures](http://hl7.org/fhir/R4/security.html#digital%20signatures)"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "security.html#patient-privacy-and-security",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "security.html#CONF-0579"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0581"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "MAY"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "Systems **MAY**   protect the confidentiality of data at rest via encryption and associated access controls."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "security.html#patient-privacy-and-security",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "security.html#CONF-0581"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0815"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "When the Server supports [ the _include search parameter], Clients **SHOULD** use the _include search parameter to retrieve referenced content instead of searching for a resource and then performing a separate search for other references (for example, Patient, Encounter, and Location) in the result set."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "general-guidance.html#client-best-practices-for-search",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "general-guidance.html#CONF-0815"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0816"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "If the Server does not support the _include search parameter, Clients **SHOULD** consolidate duplicate searches before searching for referenced resources in the result set"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "general-guidance.html#client-best-practices-for-search",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "general-guidance.html#CONF-0816"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0817"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHOULD-NOT"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : " **SHOULD  NOT** search the same data within the time stated in the `Cache-Control` header."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "general-guidance.html#client-best-practices-for-search",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "general-guidance.html#CONF-0817"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0849"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "[For the US Core Observation Screening Assessment Profile,] the Client system ... **SHALL** support [both] Reference(US Core Observation Screening Assessment Profile) [and] Reference(US Core QuestionnaireResponse Profile) for Observation.derivedFrom"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-observation-screening-assessment.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-observation-screening-assessment.html#CONF-0849"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0853"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The certifying Client application **SHALL** support the [[US Core Interpreter Needed Extension](https://hl7.org/fhir/us/core/STU8/StructureDefinition-us-core-interpreter-needed.html)] on [the [US Core Patient Profile](https://hl7.org/fhir/us/core/STU8/StructureDefinition-us-core-patient.html)] ."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-patient.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-patient.html#CONF-0853"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0854"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "The certifying Client application **SHALL** support the [[US Core Interpreter Needed Extension](https://hl7.org/fhir/us/core/STU8/StructureDefinition-us-core-interpreter-needed.html)] on [the [US Core Encounter Profile](https://hl7.org/fhir/us/core/STU8/StructureDefinition-us-core-encounter.html)]. "
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-patient.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-patient.html#CONF-0854"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0869"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : " 'Observation.performer' target profiles [US Core Practitioner Profile](https://hl7.org/fhir/us/core/STU8/StructureDefinition-us-core-practitioner.html) and [US Core Patient Profile](https://hl7.org/fhir/us/core/STU8/StructureDefinition-us-core-patient.html) are labeled Must Support.... Clients **SHALL** support both."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-simple-observation.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-simple-observation.html#CONF-0869"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0882"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "When a Reference element is labeled as *Must Support* has multiple target profiles referenced, but none are labeled as *Must Support*\n\n...\n\n- US Core Requesters **SHALL** be capable of processing  [such an element]  with a valid reference to *at least one* target profile."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "must-support.html#must-support---resource-references",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "must-support.html#CONF-0882"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0886"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "Servers can use the US Core Interpreter Needed Extension on this profile or the [US Core Patient Profile] to communicate whether a patient needs an interpreter…Client application **SHALL** support the extension on both profiles."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-encounter.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-encounter.html#CONF-0886"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0888"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "SHALL"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : " 'Observation.performer' target profiles [US Core Practitioner Profile](https://hl7.org/fhir/us/core/STU8/StructureDefinition-us-core-practitioner.html) and [US Core Patient Profile](https://hl7.org/fhir/us/core/STU8/StructureDefinition-us-core-patient.html) are labeled Must Support.... Clients **SHALL** support both."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-observation-screening-assessment.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-observation-screening-assessment.html#CONF-0888"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  },
  {
    "extension" : [{
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.key",
      "valueId" : "CONF-0911"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.conformance",
      "valueCode" : "MAY"
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.requirement",
      "valueMarkdown" : "API consumers **MAY**  query by category when accessing patient information."
    },
    {
      "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement.reference",
      "valueUrl" : "StructureDefinition-us-core-servicerequest.html#profile-specific-implementation-guidance",
      "_valueUrl" : {
        "extension" : [{
          "url" : "http://hl7.org/fhir/StructureDefinition/narrativeLink",
          "valueUrl" : "StructureDefinition-us-core-servicerequest.html#CONF-0911"
        }]
      }
    }],
    "url" : "http://hl7.org/fhir/5.0/StructureDefinition/extension-Requirements.statement"
  }],
  "identifier" : [{
    "system" : "urn:ietf:rfc:3986",
    "value" : "urn:oid:2.16.840.1.113883.4.642.40.2.36.2"
  }],
  "code" : {
    "coding" : [{
      "system" : "http://hl7.org/fhir/fhir-types",
      "code" : "Requirements"
    }]
  }
}

```
