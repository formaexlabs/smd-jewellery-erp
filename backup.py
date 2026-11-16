"""Manually back up the LOCAL SMD desktop inventory and photographs.

Usage: python backup.py [--db path] [--photos directory] [--output directory]
Never put resulting backups in GitHub, email or a shared public drive.
"""
import argparse
from pathlib import Path
from recovery import create_backup, RecoveryError


def main():
    parser = argparse.ArgumentParser(description='Create a verified local SMD jewellery ERP backup')
    parser.add_argument('--db', type=Path, help='SQLite database (defaults to desktop data folder)')
    parser.add_argument('--photos', type=Path, help='Private photos folder (defaults beside the database)')
    parser.add_argument('--output', type=Path, help='Output directory for private backup')
    args = parser.parse_args()
    try:
        location = create_backup(args.db, args.photos, args.output)
    except RecoveryError as exc:
        parser.exit(1, 'Backup FAILED: ' + str(exc) + '\n')
    print('Verified offline backup created:', location)
    print('Keep this ZIP private. It contains stock records, image files and account hashes.')


if __name__ == '__main__':
    main()
