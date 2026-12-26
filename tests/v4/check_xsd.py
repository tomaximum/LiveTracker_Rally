"""Contrôle local des extensions OpenRally, distinct de la validation du GPX complet."""
import argparse
from pathlib import Path
from lxml import etree

NS = "http://www.openrally.org/xmlschemas/GpxExtensions/"
VERSION = NS + "v1.0.3"
REFERENCE = Path(__file__).with_name("reference.gpx")


def read_xml(path):
    parser = etree.XMLParser(resolve_entities=False, load_dtd=False, no_network=True)
    tree = etree.parse(str(path), parser)
    if tree.docinfo.doctype:
        raise ValueError("Déclaration DTD non acceptée")
    return tree


def load_schema(path):
    tree = read_xml(path)
    if tree.getroot().get("targetNamespace") != VERSION:
        raise ValueError("Schéma OpenRally v1.0.3 attendu")
    if tree.xpath("//xs:include | //xs:import | //xs:redefine",
                  namespaces={"xs": "http://www.w3.org/2001/XMLSchema"}):
        raise ValueError("Schéma autonome requis")
    return etree.XMLSchema(tree)


def inspect(path, schema):
    tree = read_xml(path)
    root = tree.getroot()
    if etree.QName(root).localname != "gpx":
        raise ValueError("Racine GPX attendue")
    namespace = etree.QName(root).namespace
    count, ignored, errors = 0, 0, []
    for group in root.iter(f"{{{namespace}}}extensions" if namespace else "extensions"):
        for element in group:
            if not isinstance(element.tag, str):
                continue
            tag = etree.QName(element)
            context = f"{path}:{element.sourceline} · {tag.localname}"
            if tag.namespace != VERSION:
                if (tag.namespace or "").startswith(NS):
                    errors.append(f"{context} · Version OpenRally non prise en charge ({tag.namespace})")
                else:
                    ignored += 1
                continue
            count += 1
            if not schema.validate(element):
                errors.extend(f"{context} · {error.message}" for error in schema.error_log)
    if not count:
        errors.append(f"{path} · Aucune extension OpenRally v1.0.3 à contrôler")
    return count, ignored, errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("schema", type=Path)
    parser.add_argument("gpx", nargs="*", type=Path, default=[REFERENCE])
    args = parser.parse_args()
    try:
        schema = load_schema(args.schema)
    except (OSError, etree.Error, ValueError) as error:
        parser.error(str(error))
    failures = 0
    for path in args.gpx:
        try:
            count, ignored, errors = inspect(path, schema)
        except (OSError, etree.Error, ValueError) as error:
            print(f"{path} · {error}")
            failures += 1
            continue
        for error in errors:
            print(error)
        print(f"{path} · {count} extensions contrôlées · {ignored} ignorées · {len(errors)} erreurs")
        failures += bool(errors)
    return int(failures > 0)


if __name__ == "__main__":
    raise SystemExit(main())
