"""Initial sample datasets for the shared Records component."""

from typing import Literal

from pydantic import BaseModel

ASSETS = "Asset Inventory & Visibility"
Dataset = Literal[
    "Endpoint Discovery",
    "Endpoint Health and Performance",
    "Vulnerability Discovery",
    "Compliance Discovery",
    "Certificate Inventory",
    "Alert Triage",
    "Incident Response",
    "Threat Hunting",
    "API & Programmatic Access",
    "Client Configuration",
    "Platform Configuration",
]

SECTIONS = {
    "Endpoint Management": [
        ASSETS,
        "Endpoint Discovery",
        "Endpoint Health and Performance",
    ],
    "Exposure Management": [
        "Vulnerability Discovery",
        "Compliance Discovery",
        "Certificate Inventory",
    ],
    "Security Operations": ["Alert Triage", "Incident Response", "Threat Hunting"],
    "Platform Management": [
        "API & Programmatic Access",
        "Client Configuration",
        "Platform Configuration",
    ],
}


class Report(BaseModel):
    title: str
    columns: list[str]
    rows: list[list[str]]


def report(title: str, columns: str, *rows: str) -> Report:
    return Report(
        title=title, columns=columns.split("|"), rows=[row.split("|") for row in rows]
    )


REPORTS: dict[Dataset, Report] = {
    "Endpoint Discovery": report(
        "Discovered devices",
        "Device|Source|Site|Enrollment",
        "SEA-014|Directory|Seattle|Managed",
        "LON-006|Client|London|Managed",
        "NYC-061|Directory|New York|Pending",
        "SEA-031|Directory|Seattle|Pending",
    ),
    "Endpoint Health and Performance": report(
        "Client health",
        "Device|CPU|Memory|Last check-in",
        "SEA-014|12%|54%|1 min ago",
        "NYC-032|24%|62%|2 min ago",
        "LON-006|—|—|3 hr ago",
        "SEA-019|17%|42%|1 min ago",
    ),
    "Vulnerability Discovery": report(
        "Remediation queue",
        "Finding|Priority|Affected|Owner",
        "Browser update overdue|High|2 devices|Operations",
        "OS update pending|Medium|1 device|Engineering",
        "Runtime update available|Low|2 devices|Design",
    ),
    "Compliance Discovery": report(
        "Policy results",
        "Policy|Passing|Failing|Unknown",
        "Disk encryption|6|1|1",
        "Screen lock|7|0|1",
        "Update cadence|5|2|1",
    ),
    "Certificate Inventory": report(
        "Managed certificates",
        "Certificate|Issuer|Renewal|Owner",
        "Device identity|Internal CA|12 days|Operations",
        "Service identity|Internal CA|38 days|Engineering",
        "Client signing|Platform CA|92 days|Platform",
    ),
    "Alert Triage": report(
        "Alert queue",
        "Alert|Device|Priority|State",
        "Missed check-in|LON-006|High|New",
        "Configuration drift|SEA-014|Medium|In review",
        "Missed check-in|LON-011|Medium|Assigned",
    ),
    "Incident Response": report(
        "Cases",
        "Case|Summary|Owner|State",
        "IR-104|London client connectivity|Operations|Investigating",
        "IR-103|Policy exception|Finance|Monitoring",
        "IR-098|Update delay|Engineering|Resolved",
    ),
    "Threat Hunting": report(
        "Investigations",
        "Review|Scope|Owner|State",
        "Identity review|Finance|Security|In review",
        "Software changes|Design|Security|Scheduled",
        "Activity baseline|Engineering|Operations|Complete",
    ),
    "API & Programmatic Access": report(
        "Service accounts",
        "Account|Access|Owner|Status",
        "Inventory sync|Read inventory|Operations|Active",
        "Reporting|Read reports|Finance|Active",
        "Directory connector|Read devices|Platform|Paused",
    ),
    "Client Configuration": report(
        "Client profiles",
        "Profile|Platform|Devices|Channel|Check-in (min)",
        "Office|Windows|4|Stable|15",
        "Studio|macOS|2|Stable|30",
        "Development|Linux|2|Preview|10",
    ),
    "Platform Configuration": report(
        "Workspace settings",
        "Setting|Value|Scope|Source",
        "Time zone|UTC|Workspace|Default",
        "Reporting interval|15 min|Workspace|Policy",
        "Inventory retention|30 days|Workspace|Policy",
    ),
}
