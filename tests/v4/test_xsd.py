"""Recette indépendante avec le schéma officiel passé en argument."""
import subprocess
import sys
import tempfile
from pathlib import Path
from check_xsd import REFERENCE, VERSION, inspect, load_schema


def main(schema_path):
    schema = load_schema(schema_path)
    assert inspect(REFERENCE, schema) == (10, 0, [])
    source = REFERENCE.read_text()
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "parcours.gpx"
        path.write_text(source.replace('clear="30"', 'clear="0"'))
        count, ignored, errors = inspect(path, schema)
        assert count == 10 and not ignored and len(errors) == 2
        assert ":3 · dss" in errors[0] and ":8 · ass" in errors[1]
        run = subprocess.run([sys.executable, str(Path(__file__).with_name("check_xsd.py")),
                              schema_path, path, REFERENCE], capture_output=True, text=True)
        assert run.returncode == 1 and str(REFERENCE) in run.stdout
        path.write_text(source.replace(VERSION, VERSION + "-inconnue"))
        assert inspect(path, schema)[2]
        path.write_text(source.replace('<o:dz ', '<extra xmlns="urn:autre"/><o:dz '))
        assert inspect(path, schema) == (10, 1, [])
        path.write_text('<gpx><extensions><x/></extensions></gpx>')
        assert inspect(path, schema)[2]
        path.write_text('<!DOCTYPE gpx><gpx/>')
        try:
            inspect(path, schema)
        except ValueError as error:
            assert "DTD" in str(error)
        else:
            raise AssertionError("DTD acceptée")
    print("Contrôles XSD et traitement par lot réussis")


if __name__ == "__main__":
    main(sys.argv[1])
