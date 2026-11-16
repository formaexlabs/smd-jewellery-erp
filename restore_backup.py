"""Verify or restore an SMD desktop backup to a fresh, non-existing folder.

Examples:
 python restore_backup.py C:\\backup\\smd-backup-xxx.zip --verify-only
 python restore_backup.py C:\\backup\\smd-backup-xxx.zip --destination C:\\NewSMDData
"""
import argparse
from pathlib import Path
from recovery import RecoveryError, restore_backup, verify_backup, default_data_directory


def main():
    parser = argparse.ArgumentParser(description='Safely restore SMD ERP records and photos')
    parser.add_argument('archive', type=Path)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--verify-only', action='store_true', help='Verify without changing files')
    group.add_argument('--destination', type=Path, help='NEW folder (must not exist); use the desktop data folder on a fresh PC')
    args = parser.parse_args()
    try:
        result = verify_backup(args.archive) if args.verify_only else restore_backup(args.archive, args.destination)
    except RecoveryError as exc:
        parser.exit(1, 'Restore FAILED safely: ' + str(exc) + '\n')
    print('Verification succeeded:' if args.verify_only else 'Fresh-folder restoration succeeded:', result)
    if not args.verify_only:
        print('Original database and photos were not overwritten. Sign in using the prior owner password.')


if __name__ == '__main__':
    main()
