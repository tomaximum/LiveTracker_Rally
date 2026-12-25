"""Contrôle des éléments d'extension OpenRally de la trace synthétique."""
from pathlib import Path
import sys
from lxml import etree

schema = etree.XMLSchema(etree.parse(sys.argv[1]))
reference = etree.parse(str(Path(__file__).with_name("reference.gpx")))
elements = reference.xpath("//*[local-name()='extensions']/*")
if not elements:
    raise ValueError("Aucune extension à contrôler")
for element in elements:
    schema.assertValid(element)
print(f"{len(elements)} extensions conformes au schéma fourni")
